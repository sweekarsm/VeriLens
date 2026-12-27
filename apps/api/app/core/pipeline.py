"""End-to-end forensic analysis pipeline orchestrator (Layer 0 -> Layer 1/2 -> Layer 3 -> Persistence)."""

from __future__ import annotations

import gc
import logging
import time
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any

from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import VeriLensSettings
from app.core.calibration import load_calibration_config
from app.core.events import ForensicEventBus
from app.core.explain import build_explanation_bullets
from app.core.faces import detect_faces
from app.core.fusion import EnsembleFusionEngine
from app.core.provenance import inspect_provenance
from app.core.quality import profile_image_quality, profile_video_quality
from app.core.security import purge_job_media, utc_now
from app.core.visuals import generate_visual_artifacts
from app.db.models import AnalysisJob
from app.models.base import ModelRegistry
from app.schemas.forensic import (
    AnalysisMode,
    ComputeProfile,
    DetectorOutput,
    FaceBox,
    ForensicReport,
    HeatmapArtifact,
    QualityProfile,
    VideoTelemetry,
    VisualArtifacts,
)

logger = logging.getLogger(__name__)


def generate_job_id() -> str:
    return f"vl_{uuid.uuid4().hex[:8]}"


class ForensicPipeline:
    """Coordinates media analysis across Layer 0, Layer 1, Layer 2, Layer 3, SSE, and DB."""

    def __init__(
        self,
        settings: VeriLensSettings,
        registry: ModelRegistry,
        event_bus: ForensicEventBus,
        session_factory: async_sessionmaker[AsyncSession],
    ) -> None:
        self.settings = settings
        self.registry = registry
        self.event_bus = event_bus
        self.session_factory = session_factory
        self.calibration_config = load_calibration_config(settings.calibration_config_path)

    def _build_fusion_engine(self) -> EnsembleFusionEngine:
        specs = {mid: entry.spec for mid, entry in self.registry.entries.items()}
        for mid, entry in self.registry.entries.items():
            specs[mid] = {**entry.spec, "base_weight": entry.base_weight, "threshold": entry.threshold}
        return EnsembleFusionEngine(
            calibration_config=self.calibration_config,
            model_specs=specs,
            preferred_fusion_mode=self.registry.fusion_mode,
        )

    async def execute_job(
        self,
        *,
        job_id: str,
        file_path: Path,
        filename: str,
        media_type: str,
        mime_type: str,
        mode: AnalysisMode,
        enable_tta: bool,
    ) -> ForensicReport:
        t_start = time.perf_counter()
        profile = ComputeProfile(self.settings.compute_profile)

        async with self.session_factory() as session:
            job = await session.get(AnalysisJob, job_id)
            if job:
                job.status = "processing"
                await session.commit()

        try:
            if media_type == "image":
                report = await self._run_image_pipeline(
                    job_id=job_id,
                    file_path=file_path,
                    filename=filename,
                    mime_type=mime_type,
                    mode=mode,
                    enable_tta=enable_tta,
                    profile=profile,
                    t_start=t_start,
                )
            else:
                report = await self._run_video_pipeline(
                    job_id=job_id,
                    file_path=file_path,
                    filename=filename,
                    mime_type=mime_type,
                    mode=mode,
                    enable_tta=enable_tta,
                    profile=profile,
                    t_start=t_start,
                )

            async with self.session_factory() as session:
                job = await session.get(AnalysisJob, job_id)
                if job:
                    job.status = "completed"
                    job.processing_time_ms = report.processing_time_ms
                    job.verdict_tier = report.verdict.tier.value
                    job.fake_probability = report.verdict.fake_probability
                    job.uncertainty_margin = report.verdict.uncertainty_margin
                    job.reliability_score = report.verdict.reliability_score
                    job.suspected_type = report.verdict.suspected_type.value
                    job.thumbnail_url = report.visual_artifacts.thumbnail_url
                    job.report_json = report.model_dump_json()
                    if self.settings.ephemeral_mode:
                        purge_job_media(job_id, self.settings)
                        job.upload_path = None
                    else:
                        job.expires_at = utc_now() + timedelta(hours=self.settings.media_retention_hours)
                    await session.commit()

            await self.event_bus.publish(
                job_id,
                "complete",
                {
                    "job_id": job_id,
                    "status": "completed",
                    "tier": report.verdict.tier.value,
                    "fake_probability": report.verdict.fake_probability,
                    "processing_time_ms": report.processing_time_ms,
                },
            )
            return report

        except Exception as exc:
            logger.exception("Analysis job %s failed: %s", job_id, exc)
            async with self.session_factory() as session:
                job = await session.get(AnalysisJob, job_id)
                if job:
                    job.status = "failed"
                    job.error_message = str(exc)
                    await session.commit()
            await self.event_bus.publish(job_id, "error", {"job_id": job_id, "error": str(exc)})
            raise

    async def _run_image_pipeline(
        self,
        *,
        job_id: str,
        file_path: Path,
        filename: str,
        mime_type: str,
        mode: AnalysisMode,
        enable_tta: bool,
        profile: ComputeProfile,
        t_start: float,
    ) -> ForensicReport:
        raw_bytes = file_path.read_bytes()
        with Image.open(file_path) as opened:
            image = opened.convert("RGB")

        # Layer 0: Provenance & Quality (<250ms)
        provenance = inspect_provenance(
            raw_bytes=raw_bytes,
            file_path=file_path,
            media_type="image",
            mime_type=mime_type,
            image=image,
        )
        quality = profile_image_quality(image, encoded_bytes_len=len(raw_bytes))

        await self.event_bus.publish(
            job_id,
            "provenance_done",
            {
                "job_id": job_id,
                "c2pa_status": provenance.c2pa_status.value,
                "resolution": quality.resolution,
                "compression_severity": quality.compression_severity.value,
                "blur_score": quality.blur_score,
            },
        )

        # Face discovery for M3 alignment
        faces: list[FaceBox] = detect_faces(image)
        context: dict[str, Any] = {
            "filename_hint": filename,
            "c2pa_status": provenance.c2pa_status.value,
            "ai_metadata_tags": provenance.ai_metadata_tags,
            "face_boxes": faces,
        }

        # Layer 1: Parallel-capable image detectors
        image_entries = self.registry.get_image_detectors(only_enabled=True)
        outputs: list[DetectorOutput] = []
        heatmaps: list[HeatmapArtifact] = []
        scored_faces: list[FaceBox] = list(faces)

        for entry in image_entries:
            model_id = entry.spec["id"]
            if entry.detector is None:
                outputs.append(
                    DetectorOutput(
                        model_id=model_id,
                        slot=entry.spec.get("slot", ""),
                        status="failed",
                        error=entry.load_error or "detector_not_loaded",
                    )
                )
                await self.event_bus.publish(
                    job_id,
                    "model_progress",
                    {"job_id": job_id, "model_id": model_id, "status": "failed"},
                )
                continue

            try:
                use_tta = bool(enable_tta and mode == AnalysisMode.DEEP)
                out = entry.detector.predict(
                    image,
                    quality,
                    enable_tta=use_tta,
                    context=context,
                )
                outputs.append(out)
                if out.face_boxes:
                    scored_faces = out.face_boxes

                if out.status == "success":
                    heat = entry.detector.explain(image)
                    if heat is not None:
                        heatmaps.append(heat)

                await self.event_bus.publish(
                    job_id,
                    "model_progress",
                    {
                        "job_id": job_id,
                        "model_id": model_id,
                        "slot": out.slot,
                        "status": out.status,
                        "raw_score": out.raw_score,
                        "latency_ms": out.latency_ms,
                    },
                )
            except Exception as exc:
                logger.warning("Detector %s failed for job %s: %s", model_id, job_id, exc)
                outputs.append(
                    DetectorOutput(
                        model_id=model_id,
                        slot=entry.spec.get("slot", ""),
                        status="failed",
                        error=str(exc),
                    )
                )
                await self.event_bus.publish(
                    job_id,
                    "model_progress",
                    {"job_id": job_id, "model_id": model_id, "status": "failed", "error": str(exc)},
                )

        # Visual explainability artifacts
        visual_artifacts = generate_visual_artifacts(
            job_id=job_id,
            image=image,
            artifacts_dir=self.settings.artifacts_dir,
            heatmaps=heatmaps,
            save_original=True,
            original_ext=file_path.suffix or ".png",
        )
        await self.event_bus.publish(
            job_id,
            "heatmap_ready",
            {
                "job_id": job_id,
                "heatmap_url": visual_artifacts.heatmap_url,
                "ela_url": visual_artifacts.ela_url,
                "fft_url": visual_artifacts.fft_url,
            },
        )

        # Layer 3: Calibration, Dynamic Fusion, Uncertainty, Verdict & Explanation
        fusion = self._build_fusion_engine()
        decision = fusion.fuse(
            outputs=outputs,
            quality=quality,
            provenance=provenance,
            media_type="image",
            faces_detected=len(scored_faces),
        )
        decision.verdict.explanation_bullets = build_explanation_bullets(
            decision,
            provenance,
            quality,
            faces_detected=len(scored_faces),
        )

        total_ms = int((time.perf_counter() - t_start) * 1000)
        sha256 = provenance.exif_summary.get("sha256_prefix") or ""
        # Use full sha256 stored in DB or recompute quickly
        from app.core.provenance import compute_sha256

        sha256 = compute_sha256(raw_bytes)
        return ForensicReport(
            job_id=job_id,
            media_type="image",
            filename=filename,
            sha256=sha256,
            created_at=utc_now(),
            mode=mode,
            compute_profile=profile,
            processing_time_ms=total_ms,
            status="completed",
            verdict=decision.verdict,
            provenance=provenance,
            quality_profile=quality,
            model_results=decision.model_results,
            visual_artifacts=visual_artifacts,
            face_boxes=scored_faces,
            video_telemetry=None,
        )

    async def _run_video_pipeline(
        self,
        *,
        job_id: str,
        file_path: Path,
        filename: str,
        mime_type: str,
        mode: AnalysisMode,
        enable_tta: bool,
        profile: ComputeProfile,
        t_start: float,
    ) -> ForensicReport:
        from app.core.provenance import compute_sha256
        from app.core.video_engine import analyze_video_file

        provenance = inspect_provenance(
            file_path=file_path,
            media_type="video",
            mime_type=mime_type,
        )
        sha256 = compute_sha256(file_path.read_bytes())

        video_res = analyze_video_file(
            job_id=job_id,
            file_path=file_path,
            filename=filename,
            registry=self.registry,
            settings=self.settings,
            mode=mode,
            enable_tta=enable_tta,
            provenance=provenance,
        )

        await self.event_bus.publish(
            job_id,
            "provenance_done",
            {
                "job_id": job_id,
                "c2pa_status": provenance.c2pa_status.value,
                "resolution": video_res.quality.resolution,
                "compression_severity": video_res.quality.compression_severity.value,
                "sampled_frames": video_res.telemetry.sampled_frames,
            },
        )

        for out in video_res.outputs:
            await self.event_bus.publish(
                job_id,
                "model_progress",
                {
                    "job_id": job_id,
                    "model_id": out.model_id,
                    "slot": out.slot,
                    "status": out.status,
                    "raw_score": out.raw_score,
                    "latency_ms": out.latency_ms,
                },
            )

        await self.event_bus.publish(
            job_id,
            "heatmap_ready",
            {
                "job_id": job_id,
                "heatmap_url": video_res.visual_artifacts.heatmap_url,
                "ela_url": video_res.visual_artifacts.ela_url,
                "fft_url": video_res.visual_artifacts.fft_url,
            },
        )

        fusion = self._build_fusion_engine()
        face_count = len(video_res.telemetry.face_tracks)
        face_peak = max((t.peak_fake_prob for t in video_res.telemetry.face_tracks), default=None)
        full_peak = max((f.full_frame_fake_prob for f in video_res.telemetry.timeline), default=None)

        decision = fusion.fuse(
            outputs=video_res.outputs,
            quality=video_res.quality,
            provenance=provenance,
            media_type="video",
            faces_detected=face_count,
            video_face_peak=face_peak,
            video_full_frame_prob=full_peak,
        )
        decision.verdict.explanation_bullets = build_explanation_bullets(
            decision,
            provenance,
            video_res.quality,
            faces_detected=face_count,
            video_telemetry=video_res.telemetry,
        )

        total_ms = int((time.perf_counter() - t_start) * 1000)
        gc.collect()

        return ForensicReport(
            job_id=job_id,
            media_type="video",
            filename=filename,
            sha256=sha256,
            created_at=utc_now(),
            mode=mode,
            compute_profile=profile,
            processing_time_ms=total_ms,
            status="completed",
            verdict=decision.verdict,
            provenance=provenance,
            quality_profile=video_res.quality,
            model_results=decision.model_results,
            visual_artifacts=video_res.visual_artifacts,
            video_telemetry=video_res.telemetry,
        )
