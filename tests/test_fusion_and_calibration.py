"""Unit tests for Layer 3 probability calibration, quality-aware fusion, uncertainty, and 5-tier verdicts."""

from __future__ import annotations

import math

import numpy as np
import pytest

from app.config import get_settings
from app.core.calibration import (
    ModelCalibrationParams,
    calibrate_probability,
    compute_calibration_metrics,
    fit_model_calibration,
)
from app.core.explain import build_explanation_bullets
from app.core.fusion import EnsembleFusionEngine, StackingMetaLearner
from app.schemas.forensic import (
    C2PAStatus,
    CompressionSeverity,
    DetectorOutput,
    ProvenanceInfo,
    QualityProfile,
    SuspectedType,
    VerdictTier,
)


def _model_specs_from_config() -> dict[str, dict]:
    cfg = get_settings().load_models_yaml()
    return {m["id"]: m for m in cfg["models"]}


def _make_quality(
    *,
    resolution: tuple[int, int] = (1024, 1024),
    blur_score: float = 0.85,
    compression: CompressionSeverity = CompressionSeverity.LOW,
    is_graphic: bool = False,
    critical_failure: bool = False,
) -> QualityProfile:
    return QualityProfile(
        resolution=list(resolution),
        is_low_resolution=min(resolution) < 256,
        blur_score=blur_score,
        laplacian_variance=220.0 if blur_score > 0.6 else 18.0,
        jpeg_blockiness=0.72 if compression == CompressionSeverity.HEAVY else 0.08,
        compression_severity=compression,
        is_screenshot_or_graphic=is_graphic,
        critical_quality_failure=critical_failure,
    )


def _make_outputs(
    scores: dict[str, float | None],
    *,
    statuses: dict[str, str] | None = None,
    tta: dict[str, list[float]] | None = None,
    faces: int = 0,
) -> list[DetectorOutput]:
    slot_map = {
        "siglip_dinov2": "M1",
        "community_vit": "M2",
        "siglip_face": "M3",
        "trufor_pixel": "M4",
        "genconvit_ed_vae": "TrackA",
    }
    statuses = statuses or {}
    tta = tta or {}
    outs: list[DetectorOutput] = []
    for mid, raw in scores.items():
        status = statuses.get(mid, "success" if raw is not None else "skipped")
        outs.append(
            DetectorOutput(
                model_id=mid,
                slot=slot_map.get(mid, "M_EXT"),
                raw_score=raw,
                latency_ms=25,
                status=status,
                faces_detected=faces if mid == "siglip_face" else 0,
                tta_scores=tta.get(mid, []),
            )
        )
    return outs


def test_temperature_scaling_formula_and_edge_clamping() -> None:
    params = ModelCalibrationParams(method="temperature", temperature=2.0)
    raw = 0.90
    logit = math.log(raw / (1.0 - raw))
    expected = 1.0 / (1.0 + math.exp(-(logit / 2.0)))
    assert calibrate_probability(raw, params) == pytest.approx(expected, abs=1e-3)

    # Extreme 0.0 and 1.0 raw probabilities should not raise ZeroDivisionError or produce NaN
    low = calibrate_probability(0.0, params)
    high = calibrate_probability(1.0, params)
    assert 0.0 < low < 0.1
    assert 0.9 < high < 1.0


def test_temperature_fitting_improves_overconfident_ece() -> None:
    rng = np.random.default_rng(7)
    logits = rng.normal(0.0, 1.5, size=600)
    true_probs = 1.0 / (1.0 + np.exp(-logits))
    labels = rng.binomial(1, true_probs)
    # Artificially overconfident raw scores (T_true effectively < 1 -> logits * 3.0)
    overconfident_raw = 1.0 / (1.0 + np.exp(-(logits * 3.2)))

    params, raw_metrics, cal_metrics = fit_model_calibration(overconfident_raw, labels, method="temperature")
    assert params.temperature > 2.0
    assert cal_metrics["ece"] < raw_metrics["ece"]
    assert cal_metrics["brier_score"] < raw_metrics["brier_score"]
    assert 0.0 <= cal_metrics["auroc"] <= 1.0
    assert 0.0 <= cal_metrics["fpr_at_95_tpr"] <= 1.0

    # Also verify piecewise isotonic calibration fits cleanly
    iso_params, _, iso_metrics = fit_model_calibration(overconfident_raw, labels, method="isotonic")
    assert iso_params.method == "isotonic"
    assert len(iso_params.isotonic_x) >= 2
    assert iso_metrics["ece"] < raw_metrics["ece"]
    metrics_check = compute_calibration_metrics(overconfident_raw, labels)
    assert set(metrics_check.keys()) == {"ece", "brier_score", "auroc", "fpr_at_95_tpr"}


def test_dynamic_weighting_downweights_pixel_model_under_heavy_compression() -> None:
    cal_cfg = get_settings().load_calibration_json()
    engine = EnsembleFusionEngine(cal_cfg, _model_specs_from_config())
    outputs = _make_outputs(
        {
            "siglip_dinov2": 0.90,
            "community_vit": 0.88,
            "siglip_face": None,
            "trufor_pixel": 0.15,  # Noisy pixel detector fooled by heavy JPEG
        },
        statuses={"siglip_face": "skipped"},
    )

    clean_res = engine.fuse(outputs, _make_quality(compression=CompressionSeverity.NONE), ProvenanceInfo(), faces_detected=0)
    heavy_res = engine.fuse(outputs, _make_quality(compression=CompressionSeverity.HEAVY), ProvenanceInfo(), faces_detected=0)

    clean_weights = {m.model_id: m.dynamic_weight for m in clean_res.model_results}
    heavy_weights = {m.model_id: m.dynamic_weight for m in heavy_res.model_results}

    # Missing faces must exclude siglip_face completely without weight or 0.5 bias
    assert clean_weights["siglip_face"] == 0.0
    assert heavy_weights["siglip_face"] == 0.0
    assert sum(heavy_weights.values()) == pytest.approx(1.0, abs=1e-3)

    # Under heavy compression, M4 trufor_pixel weight drops sharply and M1 siglip_dinov2 weight rises
    assert heavy_weights["trufor_pixel"] <= clean_weights["trufor_pixel"] * 0.55
    assert heavy_weights["siglip_dinov2"] > clean_weights["siglip_dinov2"]
    assert heavy_res.quality_penalty > clean_res.quality_penalty


def test_failed_detector_graceful_degradation_raises_uncertainty() -> None:
    cal_cfg = get_settings().load_calibration_json()
    engine = EnsembleFusionEngine(cal_cfg, _model_specs_from_config())
    prov = ProvenanceInfo()
    qual = _make_quality()

    all_ok = engine.fuse(
        _make_outputs({"siglip_dinov2": 0.88, "community_vit": 0.86, "trufor_pixel": 0.84}),
        qual,
        prov,
    )
    one_failed = engine.fuse(
        _make_outputs(
            {"siglip_dinov2": 0.88, "community_vit": None, "trufor_pixel": 0.84},
            statuses={"community_vit": "failed"},
        ),
        qual,
        prov,
    )

    failed_item = next(m for m in one_failed.model_results if m.model_id == "community_vit")
    assert failed_item.status == "failed"
    assert failed_item.dynamic_weight == 0.0
    assert one_failed.verdict.uncertainty_margin > all_ok.verdict.uncertainty_margin
    assert one_failed.verdict.reliability_score < all_ok.verdict.reliability_score
    assert sum(m.dynamic_weight for m in one_failed.model_results) == pytest.approx(1.0, abs=1e-3)


def test_five_tier_verdict_and_attribution_rules() -> None:
    cal_cfg = get_settings().load_calibration_json()
    engine = EnsembleFusionEngine(cal_cfg, _model_specs_from_config())
    crisp = _make_quality(compression=CompressionSeverity.NONE)

    # 1. VERIFIED_AUTHENTIC: valid C2PA camera + low calibrated prob (<0.25)
    va = engine.fuse(
        _make_outputs({"siglip_dinov2": 0.12, "community_vit": 0.14, "trufor_pixel": 0.10}),
        crisp,
        ProvenanceInfo(c2pa_status=C2PAStatus.C2PA_VERIFIED_CAMERA, c2pa_signer="Sony Camera"),
    )
    assert va.verdict.tier == VerdictTier.VERIFIED_AUTHENTIC
    assert va.verdict.suspected_type == SuspectedType.NONE_DETECTED

    # 2. LIKELY_REAL: C2PA_ABSENT + calibrated prob < 0.30 + agreement
    lr = engine.fuse(
        _make_outputs({"siglip_dinov2": 0.16, "community_vit": 0.19, "trufor_pixel": 0.21}),
        crisp,
        ProvenanceInfo(c2pa_status=C2PAStatus.C2PA_ABSENT),
    )
    assert lr.verdict.tier == VerdictTier.LIKELY_REAL
    assert lr.verdict.suspected_type == SuspectedType.NONE_DETECTED

    # 3. INCONCLUSIVE via disagreement >= 0.25 even with extreme scores
    inc = engine.fuse(
        _make_outputs({"siglip_dinov2": 0.06, "community_vit": 0.94, "trufor_pixel": 0.08}),
        crisp,
        ProvenanceInfo(),
    )
    assert inc.disagreement_std >= 0.25
    assert inc.verdict.tier == VerdictTier.INCONCLUSIVE

    # 4. LIKELY_MANIPULATED: prob in (0.65, 0.85]
    lm = engine.fuse(
        _make_outputs({"siglip_dinov2": 0.78, "community_vit": 0.76, "trufor_pixel": 0.79}),
        crisp,
        ProvenanceInfo(),
    )
    assert 0.65 < lm.verdict.fake_probability <= 0.85
    assert lm.verdict.tier == VerdictTier.LIKELY_MANIPULATED
    assert lm.verdict.suspected_type == SuspectedType.FULL_AI_GENERATION

    # 5. HIGH_CONFIDENCE_FAKE via C2PA_AI_DISCLOSED or high agreement > 0.85
    hcf = engine.fuse(
        _make_outputs(
            {"siglip_dinov2": 0.94, "community_vit": 0.92, "siglip_face": 0.96, "trufor_pixel": 0.88},
            faces=1,
            tta={"siglip_dinov2": [0.93, 0.94, 0.95]},
        ),
        crisp,
        ProvenanceInfo(),
        faces_detected=1,
    )
    assert hcf.verdict.tier == VerdictTier.HIGH_CONFIDENCE_FAKE
    assert hcf.verdict.suspected_type == SuspectedType.FACE_MANIPULATION

    # Local splice attribution when M4 dominates while M1/M2 stay low
    splice = engine.fuse(
        _make_outputs({"siglip_dinov2": 0.52, "community_vit": 0.48, "trufor_pixel": 0.92}),
        crisp,
        ProvenanceInfo(),
    )
    assert splice.verdict.suspected_type == SuspectedType.LOCAL_INPAINTING_OR_SPLICE

    # Explanations generate clean evidence bullets
    bullets = build_explanation_bullets(hcf, ProvenanceInfo(), crisp, faces_detected=1)
    assert len(bullets) >= 1


def test_stacking_meta_learner_and_subset_fallback() -> None:
    cal_cfg = get_settings().load_calibration_json()
    specs = _model_specs_from_config()
    model_ids = ["siglip_dinov2", "community_vit", "trufor_pixel"]

    rng = np.random.default_rng(123)
    X = rng.uniform(0.05, 0.95, size=(80, len(model_ids) + 6))
    y = (X[:, 0] + X[:, 1] > 1.0).astype(int)
    meta = StackingMetaLearner.fit_logistic(model_ids, X, y)

    engine = EnsembleFusionEngine(
        cal_cfg,
        specs,
        meta_learner=meta,
        preferred_fusion_mode="stacking_meta_learner",
    )

    # All required models present -> uses stacking meta-learner
    full_res = engine.fuse(
        _make_outputs({"siglip_dinov2": 0.88, "community_vit": 0.84, "trufor_pixel": 0.80}),
        _make_quality(),
        ProvenanceInfo(),
    )
    assert full_res.verdict.fusion_method == "stacking_logistic_regression"

    # Subset present (trufor_pixel failed) -> automatically falls back to quality_aware_log_odds
    subset_res = engine.fuse(
        _make_outputs(
            {"siglip_dinov2": 0.88, "community_vit": 0.84, "trufor_pixel": None},
            statuses={"trufor_pixel": "failed"},
        ),
        _make_quality(),
        ProvenanceInfo(),
    )
    assert subset_res.verdict.fusion_method == "quality_aware_log_odds"
