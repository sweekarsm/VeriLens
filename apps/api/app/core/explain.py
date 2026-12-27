"""Layer 3: Human-readable forensic explanation generator."""

from __future__ import annotations

from app.core.fusion import FusionDecision
from app.schemas.forensic import (
    C2PAStatus,
    CompressionSeverity,
    ProvenanceInfo,
    QualityProfile,
    VerdictTier,
    VideoTelemetry,
)


def build_explanation_bullets(
    decision: FusionDecision,
    provenance: ProvenanceInfo,
    quality: QualityProfile,
    *,
    faces_detected: int = 0,
    video_telemetry: VideoTelemetry | None = None,
) -> list[str]:
    """Generate concise, evidence-grounded forensic explanation bullets."""
    bullets: list[str] = []
    verdict = decision.verdict

    # 1. Cryptographic provenance / metadata evidence
    if provenance.c2pa_status == C2PAStatus.C2PA_AI_DISCLOSED:
        gen = provenance.c2pa_generator or "trusted AI signer"
        bullets.append(f"C2PA Content Credentials explicitly disclose AI generation ({gen}).")
    elif provenance.c2pa_status == C2PAStatus.C2PA_VERIFIED_CAMERA:
        signer = provenance.c2pa_signer or "verified hardware/publisher"
        bullets.append(f"Cryptographic C2PA signature verified ({signer}) with no generative edit assertions.")
    elif provenance.c2pa_status == C2PAStatus.C2PA_TAMPERED:
        bullets.append("C2PA manifest present but cryptographic signature validation failed (tampered or re-saved).")

    if provenance.ai_metadata_tags:
        keys = ", ".join(list(provenance.ai_metadata_tags.keys())[:3])
        bullets.append(f"Generator metadata detected in file container chunks ({keys}).")

    # 2. Video track summary if applicable
    if video_telemetry is not None:
        if video_telemetry.face_tracks:
            top_track = max(video_telemetry.face_tracks, key=lambda t: t.peak_fake_prob)
            bullets.append(
                f"Face track {top_track.track_id} across {top_track.frames_present} sampled frames "
                f"reached peak synthetic probability {top_track.peak_fake_prob * 100:.1f}%."
            )
        bullets.append(
            f"Temporal coherence score measured at {video_telemetry.temporal_consistency_score * 100:.0f}% "
            f"across {video_telemetry.sampled_frames} stratified frames."
        )

    # 3. Dominant active model signals & agreement
    active = [m for m in decision.model_results if m.status == "success" and m.calibrated_score is not None]
    if active:
        top_models = sorted(active, key=lambda m: m.dynamic_weight, reverse=True)[:2]
        summary_parts = [
            f"{m.display_name or m.model_id} ({m.calibrated_score * 100:.1f}% @ wt {m.dynamic_weight:.2f})"
            for m in top_models
            if m.calibrated_score is not None
        ]
        if decision.disagreement_std < 0.12:
            agree_label = "strong inter-model agreement"
        elif decision.disagreement_std < 0.25:
            agree_label = "moderate inter-model variance"
        else:
            agree_label = "high inter-model disagreement"
        bullets.append(
            f"Primary detectors {', '.join(summary_parts)} show {agree_label} "
            f"(std: {decision.disagreement_std:.3f})."
        )

    if faces_detected == 0:
        bullets.append("No human faces detected; face-specialist models were excluded from weight normalization.")

    # 4. Quality & resilience caveats
    if quality.compression_severity in {CompressionSeverity.MODERATE, CompressionSeverity.HEAVY}:
        bullets.append(
            f"Input exhibits {quality.compression_severity.value} compression artifacts; "
            "pixel/noise forensics were down-weighted in favor of foundation models."
        )
    if quality.is_low_resolution:
        w, h = quality.resolution
        bullets.append(f"Low input resolution ({w}x{h}) increased uncertainty margin to ±{verdict.uncertainty_margin * 100:.1f}%.")

    failed = [m.model_id for m in decision.model_results if m.status == "failed"]
    if failed:
        bullets.append(
            f"Graceful degradation active: detector(s) {', '.join(failed)} failed/timed out and were excluded "
            "with proportional uncertainty inflation."
        )

    if verdict.tier == VerdictTier.INCONCLUSIVE and decision.disagreement_std >= 0.25:
        bullets.append("Conflicting detector signals crossed disagreement threshold (>= 0.25), routing verdict to INCONCLUSIVE.")

    return bullets
