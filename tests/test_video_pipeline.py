"""Tests for Milestone 3: Dual-Track Video Engine, Top-K Peak Aggregation, and Memory Safety."""

from __future__ import annotations

import gc
import tracemalloc
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import VeriLensSettings
from app.core.video_engine import analyze_video_file, top_k_peak_weighted_aggregation
from app.main import create_app
from app.models.base import ModelRegistry
from app.schemas.forensic import AnalysisMode, ForensicReport, ProvenanceInfo, SuspectedType


def _write_synthetic_test_video(
    path: Path,
    *,
    num_frames: int = 240,
    fps: float = 24.0,
    with_face: bool = True,
) -> None:
    w, h = 320, 240
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (w, h))
    assert writer.isOpened()
    rng = np.random.default_rng(77)
    try:
        for idx in range(num_frames):
            # Shot boundary mid-way at frame 120
            base_shift = 35 if idx >= 120 else 0
            yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
            bg = np.stack(
                [
                    np.clip(80 + base_shift + 40 * np.sin((xx + idx * 2) / 30.0), 0, 255),
                    np.clip(110 + 35 * np.cos((yy + idx) / 25.0), 0, 255),
                    np.clip(145 - base_shift + rng.normal(0, 4, size=(h, w)), 0, 255),
                ],
                axis=-1,
            ).astype(np.uint8)
            if with_face:
                cx = w // 2 + int(8 * np.sin(idx / 8.0))
                cy = h // 2
                cv2.ellipse(bg, (cx, cy), (42, 56), 0, 0, 360, (205, 162, 138), -1)
                cv2.circle(bg, (cx - 14, cy - 12), 5, (40, 35, 35), -1)
                cv2.circle(bg, (cx + 14, cy - 12), 5, (40, 35, 35), -1)
                cv2.ellipse(bg, (cx, cy + 18), (14, 6), 0, 0, 180, (140, 75, 75), 2)
            writer.write(cv2.cvtColor(bg, cv2.COLOR_RGB2BGR))
    finally:
        writer.release()


def test_top_k_peak_weighted_aggregation_catches_short_splice() -> None:
    # 16 clean frames (~0.10) + 4 contiguous tampered frames (~0.95)
    scores = [0.10] * 8 + [0.95] * 4 + [0.10] * 8
    naive_mean = sum(scores) / len(scores)
    agg = top_k_peak_weighted_aggregation(scores, top_fraction=0.20)
    assert naive_mean < 0.30
    assert agg > 0.68  # 0.70 * 0.95 + 0.30 * 0.10 = 0.695


def test_ten_second_video_telemetry_and_no_memory_leak(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("VERILENS_COMPUTE_PROFILE", "lite")
    monkeypatch.setenv("VERILENS_DATA_DIR", str(tmp_path / "data"))
    settings = VeriLensSettings()
    settings.ensure_directories()

    video_path = tmp_path / "face_swap_10s_test.mp4"
    _write_synthetic_test_video(video_path, num_frames=240, fps=24.0, with_face=True)

    registry = ModelRegistry(settings=settings)
    registry.warmup()

    # Warm run before measuring retained heap delta
    _ = analyze_video_file(
        job_id="vl_warm",
        file_path=video_path,
        filename="face_swap_10s_test.mp4",
        registry=registry,
        settings=settings,
        mode=AnalysisMode.DEEP,
        enable_tta=False,
        provenance=ProvenanceInfo(),
    )
    gc.collect()
    tracemalloc.start()
    snap_before = tracemalloc.take_snapshot()

    res = analyze_video_file(
        job_id="vl_memcheck",
        file_path=video_path,
        filename="face_swap_10s_test.mp4",
        registry=registry,
        settings=settings,
        mode=AnalysisMode.DEEP,
        enable_tta=False,
        provenance=ProvenanceInfo(),
    )
    gc.collect()
    snap_after = tracemalloc.take_snapshot()
    tracemalloc.stop()

    stats = snap_after.compare_to(snap_before, "lineno")
    retained_bytes = sum(max(0, s.size_diff) for s in stats)
    assert retained_bytes < 15 * 1024 * 1024  # Strictly <15MB retained after gc

    tel = res.telemetry
    assert tel.duration_sec >= 9.5
    assert tel.fps == pytest.approx(24.0, abs=1.0)
    assert tel.sampled_frames == 16
    assert 0.0 <= tel.temporal_consistency_score <= 1.0
    assert len(tel.timeline) == 16
    assert len(tel.face_tracks) >= 1
    assert tel.face_tracks[0].track_id == "Face_1"
    assert tel.face_tracks[0].frames_present >= 8
    assert tel.face_tracks[0].thumbnail_url is not None


def test_api_video_upload_full_frame_track_b(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("VERILENS_COMPUTE_PROFILE", "lite")
    monkeypatch.setenv("VERILENS_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{(tmp_path / 'vid_test.db').as_posix()}")

    video_path = tmp_path / "sora_no_face.mp4"
    _write_synthetic_test_video(video_path, num_frames=72, fps=24.0, with_face=False)

    settings = VeriLensSettings()
    app = create_app(custom_settings=settings)
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/analyze",
            files={"file": ("sora_synthetic_clip.mp4", video_path.read_bytes(), "video/mp4")},
            data={"mode": "deep"},
        )
        assert resp.status_code == 200
        job_id = resp.json()["job_id"]

        rep_resp = client.get(f"/api/v1/analyze/{job_id}")
        assert rep_resp.status_code == 200
        report = ForensicReport.model_validate(rep_resp.json())
        assert report.media_type == "video"
        assert report.video_telemetry is not None
        assert len(report.video_telemetry.timeline) >= 8
        assert report.verdict.suspected_type in {
            SuspectedType.SYNTHETIC_VIDEO_GENERATION,
            SuspectedType.NONE_DETECTED,
        }
        # Face-only models must cleanly report 0 weight when no faces are present
        for mr in report.model_results:
            if mr.model_id in {"genconvit_ed_vae", "siglip_face"}:
                assert mr.status == "skipped"
                assert mr.dynamic_weight == 0.0
