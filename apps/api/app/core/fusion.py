"""Layer 3: Quality-aware dynamic ensemble fusion, meta-learner, uncertainty, and 5-tier verdict."""

from __future__ import annotations

import math
import pickle
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.linear_model import LogisticRegression

from app.core.calibration import ModelCalibrationParams, calibrate_probability, prob_to_logit, sigmoid
from app.schemas.forensic import (
    C2PAStatus,
    CompressionSeverity,
    DetectorOutput,
    ModelResult,
    ProvenanceInfo,
    QualityProfile,
    SuspectedType,
    VERDICT_COLOR_TOKENS,
    Verdict,
    VerdictTier,
)

COMPRESSION_LEVEL_MAP: dict[CompressionSeverity, float] = {
    CompressionSeverity.NONE: 0.0,
    CompressionSeverity.LOW: 0.15,
    CompressionSeverity.MODERATE: 0.50,
    CompressionSeverity.HEAVY: 0.90,
}


@dataclass
class StackingMetaLearner:
    """Regularized Logistic Regression or LightGBM meta-learner with automatic subset fallback."""

    model_ids: list[str]
    estimator: Any
    estimator_type: str = "logistic_regression"

    @staticmethod
    def build_feature_vector(
        calibrated_by_id: dict[str, float],
        model_ids: list[str],
        quality_profile: QualityProfile,
        model_variance: float,
    ) -> np.ndarray:
        probs = [calibrated_by_id[mid] for mid in model_ids]
        comp_num = COMPRESSION_LEVEL_MAP.get(quality_profile.compression_severity, 0.15)
        quality_feats = [
            float(quality_profile.blur_score),
            float(quality_profile.jpeg_blockiness),
            comp_num,
            1.0 if quality_profile.is_low_resolution else 0.0,
            1.0 if quality_profile.is_screenshot_or_graphic else 0.0,
            float(model_variance),
        ]
        return np.asarray(probs + quality_feats, dtype=np.float64).reshape(1, -1)

    @classmethod
    def fit_logistic(
        cls,
        model_ids: list[str],
        X: np.ndarray,
        y: np.ndarray,
        *,
        c_reg: float = 1.0,
    ) -> StackingMetaLearner:
        clf = LogisticRegression(C=c_reg, max_iter=1000, random_state=42)
        clf.fit(X, y)
        return cls(model_ids=model_ids, estimator=clf, estimator_type="logistic_regression")

    @classmethod
    def fit_lightgbm(
        cls,
        model_ids: list[str],
        X: np.ndarray,
        y: np.ndarray,
    ) -> StackingMetaLearner:
        import lightgbm as lgb

        clf = lgb.LGBMClassifier(
            n_estimators=40,
            max_depth=3,
            learning_rate=0.08,
            reg_lambda=2.0,
            random_state=42,
            verbose=-1,
        )
        clf.fit(X, y)
        return cls(model_ids=model_ids, estimator=clf, estimator_type="lightgbm")

    def can_predict(self, active_model_ids: set[str]) -> bool:
        return all(mid in active_model_ids for mid in self.model_ids)

    def predict(
        self,
        calibrated_by_id: dict[str, float],
        quality_profile: QualityProfile,
        model_variance: float,
    ) -> float | None:
        if not self.can_predict(set(calibrated_by_id.keys())):
            return None
        feats = self.build_feature_vector(calibrated_by_id, self.model_ids, quality_profile, model_variance)
        prob = float(self.estimator.predict_proba(feats)[0, 1])
        return round(float(np.clip(prob, 0.001, 0.999)), 4)

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("wb") as fh:
            pickle.dump(self, fh)

    @classmethod
    def load(cls, path: Path) -> StackingMetaLearner:
        with path.open("rb") as fh:
            obj = pickle.load(fh)
        if not isinstance(obj, cls):
            raise TypeError(f"Expected StackingMetaLearner in {path}, got {type(obj)}")
        return obj


@dataclass(slots=True)
class FusionDecision:
    verdict: Verdict
    model_results: list[ModelResult]
    disagreement_std: float
    tta_std: float
    quality_penalty: float


@dataclass
class EnsembleFusionEngine:
    """Performs per-model calibration, dynamic quality weighting, uncertainty estimation, and 5-tier triaging."""

    calibration_config: dict[str, Any]
    model_specs: dict[str, dict[str, Any]] = field(default_factory=dict)
    meta_learner: StackingMetaLearner | None = None
    preferred_fusion_mode: str = "quality_aware_log_odds"

    def __post_init__(self) -> None:
        fusion_cfg = self.calibration_config.get("fusion") or {}
        if not self.preferred_fusion_mode:
            self.preferred_fusion_mode = fusion_cfg.get("default_method", "quality_aware_log_odds")

    def _get_model_cal_params(self, model_id: str) -> ModelCalibrationParams:
        models_map = self.calibration_config.get("models") or {}
        return ModelCalibrationParams.from_dict(models_map.get(model_id))

    def _compute_degradation_intensity(self, q: QualityProfile) -> float:
        comp_sig = COMPRESSION_LEVEL_MAP.get(q.compression_severity, 0.15)
        blur_sig = max(0.0, (0.45 - q.blur_score) / 0.45) * 0.75
        low_res_sig = 0.35 if q.is_low_resolution else 0.0
        return float(np.clip(max(comp_sig, blur_sig, low_res_sig), 0.0, 1.0))

    def _compute_dynamic_raw_weight(
        self,
        output: DetectorOutput,
        quality: QualityProfile,
        faces_detected: int,
    ) -> float:
        spec = self.model_specs.get(output.model_id, {})
        base_weight = float(spec.get("base_weight", 0.25))
        requires_face = bool(spec.get("requires_face", False))
        sensitivity = float(spec.get("degradation_sensitivity", 0.25))
        fusion_cfg = self.calibration_config.get("fusion") or {}
        max_pixel_downweight = float(fusion_cfg.get("heavy_compression_pixel_downweight", 0.60))
        face_boost = float(fusion_cfg.get("face_detected_boost", 1.35))

        if requires_face and faces_detected <= 0:
            return 0.0

        weight = base_weight
        if requires_face and faces_detected > 0:
            weight *= face_boost

        degradation = self._compute_degradation_intensity(quality)
        if degradation > 0.05:
            if sensitivity >= 0.50:
                # Pixel/noise-sensitive detectors (M4 TruFor/ELA/FFT) down-weighted by up to 60%
                down_factor = 1.0 - min(max_pixel_downweight, max_pixel_downweight * degradation * sensitivity / 0.85)
                weight *= max(0.15, down_factor)
            elif sensitivity <= 0.25:
                # Degradation-robust foundation models (M1 SigLIP2+DINOv2) receive elevated weight
                weight *= 1.0 + 0.45 * degradation

        return max(weight, 0.0)

    def _triage_verdict(
        self,
        fake_prob: float,
        disagreement: float,
        provenance: ProvenanceInfo,
        quality: QualityProfile,
    ) -> VerdictTier:
        thresholds = (self.calibration_config.get("fusion") or {}).get("thresholds") or {}
        va_max = float(thresholds.get("verified_authentic_max_prob", 0.25))
        lr_max = float(thresholds.get("likely_real_max_prob", 0.30))
        lr_max_dis = float(thresholds.get("likely_real_max_disagreement", 0.18))
        inc_min = float(thresholds.get("inconclusive_min_prob", 0.30))
        inc_max = float(thresholds.get("inconclusive_max_prob", 0.65))
        inc_min_dis = float(thresholds.get("inconclusive_min_disagreement", 0.25))
        lm_max = float(thresholds.get("likely_manipulated_max_prob", 0.85))
        hcf_min = float(thresholds.get("high_confidence_fake_min_prob", 0.85))

        if provenance.c2pa_status == C2PAStatus.C2PA_AI_DISCLOSED:
            return VerdictTier.HIGH_CONFIDENCE_FAKE

        if provenance.c2pa_status == C2PAStatus.C2PA_VERIFIED_CAMERA and fake_prob < va_max:
            return VerdictTier.VERIFIED_AUTHENTIC

        if quality.critical_quality_failure or disagreement >= inc_min_dis or (inc_min <= fake_prob <= inc_max):
            return VerdictTier.INCONCLUSIVE

        if fake_prob > hcf_min:
            return VerdictTier.HIGH_CONFIDENCE_FAKE

        if inc_max < fake_prob <= lm_max:
            return VerdictTier.LIKELY_MANIPULATED

        if fake_prob < lr_max and disagreement < lr_max_dis:
            return VerdictTier.LIKELY_REAL

        return VerdictTier.INCONCLUSIVE

    def _attribute_manipulation(
        self,
        tier: VerdictTier,
        media_type: str,
        calibrated_by_id: dict[str, float],
        faces_detected: int,
        video_face_peak: float | None = None,
        video_full_frame_prob: float | None = None,
    ) -> SuspectedType:
        if tier in {VerdictTier.VERIFIED_AUTHENTIC, VerdictTier.LIKELY_REAL}:
            return SuspectedType.NONE_DETECTED

        if media_type == "video":
            track_a = max(
                calibrated_by_id.get("genconvit_ed_vae", 0.0),
                calibrated_by_id.get("siglip_face", 0.0),
                video_face_peak or 0.0,
            )
            full_frame = max(
                calibrated_by_id.get("siglip_dinov2", 0.0),
                calibrated_by_id.get("community_vit", 0.0),
                video_full_frame_prob or 0.0,
            )
            if faces_detected > 0 and track_a >= 0.62 and track_a >= full_frame - 0.08:
                return SuspectedType.FACE_MANIPULATION
            return SuspectedType.SYNTHETIC_VIDEO_GENERATION

        face_prob = calibrated_by_id.get("siglip_face", 0.0)
        m1_prob = calibrated_by_id.get("siglip_dinov2", 0.0)
        m2_prob = calibrated_by_id.get("community_vit", 0.0)
        m4_prob = calibrated_by_id.get("trufor_pixel", 0.0)
        global_prob = max(m1_prob, m2_prob)

        if m4_prob >= 0.65 and global_prob < 0.58:
            return SuspectedType.LOCAL_INPAINTING_OR_SPLICE
        if faces_detected > 0 and face_prob >= 0.65 and face_prob >= global_prob - 0.05:
            return SuspectedType.FACE_MANIPULATION
        return SuspectedType.FULL_AI_GENERATION

    def fuse(
        self,
        outputs: list[DetectorOutput],
        quality: QualityProfile,
        provenance: ProvenanceInfo,
        *,
        media_type: str = "image",
        faces_detected: int = 0,
        fusion_mode: str | None = None,
        video_face_peak: float | None = None,
        video_full_frame_prob: float | None = None,
    ) -> FusionDecision:
        """Calibrate detector scores, adapt weights, fuse predictions, quantify uncertainty, and triage."""
        active_mode = fusion_mode or self.preferred_fusion_mode

        active_entries: list[tuple[DetectorOutput, float, float]] = []
        failed_weight_sum = 0.0
        total_configured_weight = 0.0
        model_results_map: dict[str, ModelResult] = {}

        for out in outputs:
            spec = self.model_specs.get(out.model_id, {})
            display_name = spec.get("display_name", out.model_id)
            requires_face = bool(spec.get("requires_face", False))
            base_w = float(spec.get("base_weight", 0.25))
            if not (requires_face and faces_detected <= 0):
                total_configured_weight += base_w

            if out.status == "failed" or (out.status == "success" and out.raw_score is None):
                failed_weight_sum += base_w
                model_results_map[out.model_id] = ModelResult(
                    model_id=out.model_id,
                    slot=out.slot,
                    display_name=display_name,
                    raw_score=None,
                    calibrated_score=None,
                    dynamic_weight=0.0,
                    latency_ms=out.latency_ms,
                    status="failed",
                    error=out.error or "detector_failed",
                )
                continue

            if out.status == "skipped" or (requires_face and faces_detected <= 0):
                model_results_map[out.model_id] = ModelResult(
                    model_id=out.model_id,
                    slot=out.slot,
                    display_name=display_name,
                    raw_score=None,
                    calibrated_score=None,
                    dynamic_weight=0.0,
                    latency_ms=out.latency_ms,
                    status="skipped",
                    error=out.error,
                )
                continue

            cal_params = self._get_model_cal_params(out.model_id)
            cal_score = calibrate_probability(float(out.raw_score), cal_params)
            raw_w = self._compute_dynamic_raw_weight(out, quality, faces_detected)
            if raw_w <= 0.0:
                model_results_map[out.model_id] = ModelResult(
                    model_id=out.model_id,
                    slot=out.slot,
                    display_name=display_name,
                    raw_score=round(float(out.raw_score), 4),
                    calibrated_score=cal_score,
                    dynamic_weight=0.0,
                    latency_ms=out.latency_ms,
                    status="skipped",
                )
                continue

            active_entries.append((out, cal_score, raw_w))

        if not active_entries:
            verdict = Verdict(
                tier=VerdictTier.INCONCLUSIVE,
                color_token=VERDICT_COLOR_TOKENS[VerdictTier.INCONCLUSIVE],
                fake_probability=0.5,
                uncertainty_margin=0.45,
                reliability_score=0.05,
                suspected_type=SuspectedType.NONE_DETECTED,
                fusion_method="fallback_no_active_detectors",
                explanation_bullets=["No forensic detectors produced valid outputs; manual review required."],
            )
            return FusionDecision(
                verdict=verdict,
                model_results=[model_results_map[o.model_id] for o in outputs],
                disagreement_std=0.0,
                tta_std=0.0,
                quality_penalty=0.35,
            )

        total_w = sum(item[2] for item in active_entries)
        normalized: list[tuple[DetectorOutput, float, float]] = [
            (out, cal, round(w / total_w, 6)) for out, cal, w in active_entries
        ]

        calibrated_by_id: dict[str, float] = {}
        for out, cal, norm_w in normalized:
            spec = self.model_specs.get(out.model_id, {})
            calibrated_by_id[out.model_id] = cal
            model_results_map[out.model_id] = ModelResult(
                model_id=out.model_id,
                slot=out.slot,
                display_name=spec.get("display_name", out.model_id),
                raw_score=round(float(out.raw_score), 4),
                calibrated_score=cal,
                dynamic_weight=round(norm_w, 4),
                latency_ms=out.latency_ms,
                status="success",
            )

        # Compute weighted mean & inter-model disagreement (sigma_ens)
        weights_arr = np.asarray([w for _, _, w in normalized], dtype=np.float64)
        weights_arr = weights_arr / weights_arr.sum()
        probs_arr = np.asarray([c for _, c, _ in normalized], dtype=np.float64)
        weighted_mean = float(np.sum(weights_arr * probs_arr))
        sigma_ens = float(math.sqrt(max(0.0, float(np.sum(weights_arr * ((probs_arr - weighted_mean) ** 2))))))

        # Compute TTA stability (sigma_tta) when TTA perturbations are available
        tta_stds: list[float] = []
        tta_weights: list[float] = []
        for out, _, w in normalized:
            if len(out.tta_scores) >= 2:
                cal_params = self._get_model_cal_params(out.model_id)
                cal_tta = [calibrate_probability(s, cal_params) for s in out.tta_scores]
                tta_stds.append(float(np.std(cal_tta)))
                tta_weights.append(w)
        sigma_tta = (
            float(np.average(tta_stds, weights=tta_weights))
            if tta_stds and sum(tta_weights) > 0
            else 0.0
        )

        # Compute Input Degradation Penalty (u_qual) + detector failure penalty
        u_qual = 0.0
        if quality.is_low_resolution:
            u_qual += 0.08
        if quality.compression_severity == CompressionSeverity.HEAVY:
            u_qual += 0.08
        elif quality.compression_severity == CompressionSeverity.MODERATE:
            u_qual += 0.035
        if quality.blur_score < 0.30:
            u_qual += 0.05
        if quality.is_screenshot_or_graphic:
            u_qual += 0.05
        if total_configured_weight > 0 and failed_weight_sum > 0:
            failed_frac = min(1.0, failed_weight_sum / total_configured_weight)
            u_qual += 0.12 * failed_frac

        # Fusion: optional stacking meta-learner with automatic weighted log-odds fallback
        used_method = "quality_aware_log_odds"
        fused_prob: float | None = None
        if active_mode == "stacking_meta_learner" and self.meta_learner is not None:
            fused_prob = self.meta_learner.predict(calibrated_by_id, quality, sigma_ens**2)
            if fused_prob is not None:
                used_method = f"stacking_{self.meta_learner.estimator_type}"

        if fused_prob is None:
            fused_logit = sum(float(w) * prob_to_logit(float(c)) for (_, c, _), w in zip(normalized, weights_arr))
            fused_prob = round(sigmoid(fused_logit), 4)
            used_method = "quality_aware_log_odds"

        # Cryptographic AI disclosure overrides neural probability floor if disclosed
        if provenance.c2pa_status == C2PAStatus.C2PA_AI_DISCLOSED:
            fused_prob = max(fused_prob, 0.94)

        uncertainty_margin = float(
            np.clip(round(math.sqrt((1.05 * sigma_ens) ** 2 + sigma_tta**2) + u_qual + 0.015, 4), 0.01, 0.49)
        )
        reliability_score = float(
            np.clip(round(1.0 - min(0.95, 1.85 * sigma_ens + 1.25 * sigma_tta + 1.35 * u_qual), 4), 0.05, 0.99)
        )

        tier = self._triage_verdict(fused_prob, sigma_ens, provenance, quality)
        suspected_type = self._attribute_manipulation(
            tier=tier,
            media_type=media_type,
            calibrated_by_id=calibrated_by_id,
            faces_detected=faces_detected,
            video_face_peak=video_face_peak,
            video_full_frame_prob=video_full_frame_prob,
        )

        verdict = Verdict(
            tier=tier,
            color_token=VERDICT_COLOR_TOKENS[tier],
            fake_probability=round(fused_prob, 4),
            uncertainty_margin=uncertainty_margin,
            reliability_score=reliability_score,
            suspected_type=suspected_type,
            fusion_method=used_method,
            explanation_bullets=[],
        )

        return FusionDecision(
            verdict=verdict,
            model_results=[model_results_map[o.model_id] for o in outputs if o.model_id in model_results_map],
            disagreement_std=round(sigma_ens, 4),
            tta_std=round(sigma_tta, 4),
            quality_penalty=round(u_qual, 4),
        )
