"""Integration tests for Milestone 2: Image Forensics, SSE streaming, visual artifacts, and SQLite persistence."""

from __future__ import annotations

import io
import json
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image, PngImagePlugin

from app.config import VeriLensSettings
from app.main import create_app
from app.schemas.forensic import ForensicReport


def _make_sample_png(ai_chunk: bool = False) -> bytes:
    rng = np.random.default_rng(11)
    arr = rng.integers(40, 210, size=(320, 320, 3), dtype=np.uint8)
    img = Image.fromarray(arr, mode="RGB")
    buf = io.BytesIO()
    if ai_chunk:
        meta = PngImagePlugin.PngInfo()
        meta.add_text("parameters", "flux portrait prompt, steps: 25")
        img.save(buf, format="PNG", pnginfo=meta)
    else:
        img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture()
def api_client(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("VERILENS_COMPUTE_PROFILE", "lite")
    monkeypatch.setenv("VERILENS_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{(tmp_path / 'verilens_test.db').as_posix()}")

    settings = VeriLensSettings()
    app = create_app(custom_settings=settings)
    with TestClient(app) as client:
        yield client, settings


def test_image_upload_streams_sse_saves_artifacts_and_persists_report(api_client) -> None:
    client, settings = api_client
    png_bytes = _make_sample_png(ai_chunk=True)

    # 1. Upload image for deep analysis
    resp = client.post(
        "/api/v1/analyze",
        files={"file": ("flux_test_sample.png", png_bytes, "image/png")},
        data={"mode": "deep", "enable_tta": "true"},
    )
    assert resp.status_code == 200
    body = resp.json()
    job_id = body["job_id"]
    assert job_id.startswith("vl_")
    assert body["media_type"] == "image"

    # 2. Consume SSE stream and verify ordered pipeline stage events
    events: list[str] = []
    with client.stream("GET", f"/api/v1/analyze/{job_id}/stream") as sse_resp:
        assert sse_resp.status_code == 200
        for line in sse_resp.iter_lines():
            if line.startswith("event:"):
                events.append(line.split(":", 1)[1].strip())
            if events and events[-1] == "complete":
                break

    assert "provenance_done" in events
    assert "model_progress" in events
    assert "heatmap_ready" in events
    assert "complete" in events

    # 3. Fetch canonical ForensicReport JSON and validate schema
    report_resp = client.get(f"/api/v1/analyze/{job_id}")
    assert report_resp.status_code == 200
    report = ForensicReport.model_validate(report_resp.json())
    assert report.job_id == job_id
    assert report.media_type == "image"
    assert len(report.model_results) == 4
    assert 0.0 <= report.verdict.fake_probability <= 1.0
    assert 0.0 < report.verdict.uncertainty_margin < 0.5
    assert len(report.verdict.explanation_bullets) >= 1

    # 4. Verify visual artifacts exist on disk and resolve via /artifacts
    for url_attr in ("original_url", "thumbnail_url", "heatmap_url", "ela_url", "fft_url"):
        url = getattr(report.visual_artifacts, url_attr)
        assert url is not None and url.startswith(f"/artifacts/{job_id}/")
        art_resp = client.get(url)
        assert art_resp.status_code == 200
        assert len(art_resp.content) > 100

    # 5. Verify history, models observatory, and feedback persistence
    hist_resp = client.get("/api/v1/history")
    assert hist_resp.status_code == 200
    hist = hist_resp.json()
    assert hist["total"] >= 1
    assert any(item["job_id"] == job_id for item in hist["items"])

    fb_resp = client.post(f"/api/v1/analyze/{job_id}/feedback", json={"label": "fake", "notes": "Verified synthetic"})
    assert fb_resp.status_code == 200
    assert fb_resp.json()["label"] == "fake"


def test_batch_upload_and_model_observatory_toggle(api_client) -> None:
    client, _ = api_client
    img_a = _make_sample_png(ai_chunk=False)
    img_b = _make_sample_png(ai_chunk=True)

    # Toggle a detector off via PATCH /api/v1/models
    patch_resp = client.patch("/api/v1/models", json={"model_id": "community_vit", "enabled": False})
    assert patch_resp.status_code == 200
    models_map = {m["id"]: m for m in patch_resp.json()["models"]}
    assert models_map["community_vit"]["enabled"] is False

    # Re-enable
    patch_resp2 = client.patch("/api/v1/models", json={"model_id": "community_vit", "enabled": True})
    assert patch_resp2.status_code == 200

    # Batch upload 2 files
    batch_resp = client.post(
        "/api/v1/analyze/batch",
        files=[
            ("files", ("sample_a.png", img_a, "image/png")),
            ("files", ("sample_b.png", img_b, "image/png")),
        ],
        data={"mode": "fast"},
    )
    assert batch_resp.status_code == 200
    batch_data = batch_resp.json()
    assert batch_data["total_files"] == 2
    assert len(batch_data["job_ids"]) == 2

    # Poll until both complete
    for jid in batch_data["job_ids"]:
        deadline = time.time() + 10.0
        while time.time() < deadline:
            r = client.get(f"/api/v1/analyze/{jid}")
            if r.status_code == 200:
                break
            time.sleep(0.05)
        assert r.status_code == 200


def test_demo_gallery_endpoint_and_magic_byte_rejection(api_client) -> None:
    client, _ = api_client
    demos_resp = client.get("/api/v1/demos")
    assert demos_resp.status_code == 200
    demos = demos_resp.json()
    assert len(demos) == 6

    # Run a demo asset via demo_id
    run_demo = client.post("/api/v1/analyze", data={"demo_id": "authentic_camera_photo", "mode": "fast"})
    assert run_demo.status_code == 200
    jid = run_demo.json()["job_id"]
    rep = client.get(f"/api/v1/analyze/{jid}")
    assert rep.status_code == 200
    assert rep.json()["verdict"]["tier"] == "VERIFIED_AUTHENTIC"

    # Spoofed .jpg containing plain text must be rejected by magic bytes
    bad_resp = client.post(
        "/api/v1/analyze",
        files={"file": ("evil.jpg", b"not really an image file!!", "image/jpeg")},
    )
    assert bad_resp.status_code == 400
