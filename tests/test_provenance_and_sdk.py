"""Tests for Layer 0 provenance/quality profiling and Detector SDK / mock registry."""

from __future__ import annotations

import io
import json
import os
import time

import numpy as np
from PIL import Image, PngImagePlugin

from app.config import VeriLensSettings
from app.core.provenance import inspect_provenance
from app.core.quality import profile_image_quality
from app.models.base import ModelRegistry
from app.schemas.forensic import C2PAStatus, CompressionSeverity


def _make_textured_image(size: tuple[int, int] = (512, 512)) -> Image.Image:
    rng = np.random.default_rng(42)
    yy, xx = np.mgrid[0:size[1], 0:size[0]]
    base = np.stack(
        [
            (np.sin(xx / 12.0) * 60 + 128).astype(np.float32),
            (np.cos(yy / 14.0) * 60 + 128).astype(np.float32),
            ((xx + yy) % 255).astype(np.float32),
        ],
        axis=-1,
    )
    noise = rng.normal(0.0, 12.0, size=(size[1], size[0], 3))
    arr = np.clip(base + noise, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, mode="RGB")


def test_layer0_png_ai_chunks_phash_and_c2pa_markers() -> None:
    img = _make_textured_image((384, 384))
    meta = PngImagePlugin.PngInfo()
    meta.add_text("parameters", "flux cinematic portrait, steps: 28, sampler: euler")
    buf = io.BytesIO()
    img.save(buf, format="PNG", pnginfo=meta)
    raw = buf.getvalue()

    t0 = time.perf_counter()
    prov = inspect_provenance(raw_bytes=raw, media_type="image", mime_type="image/png")
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    assert elapsed_ms < 250.0
    assert prov.c2pa_status == C2PAStatus.C2PA_ABSENT
    assert "png:parameters" in prov.ai_metadata_tags
    assert prov.phash is not None and len(prov.phash) == 16

    # Embedded VeriLens C2PA fixture markers resolve accurately
    disclosed_bytes = raw + b"verilens_c2pa:" + json.dumps(
        {"status": "C2PA_AI_DISCLOSED", "generator": "Adobe Firefly 3"}
    ).encode("utf-8")
    prov_ai = inspect_provenance(raw_bytes=disclosed_bytes, media_type="image", mime_type="image/png")
    assert prov_ai.c2pa_status == C2PAStatus.C2PA_AI_DISCLOSED
    assert prov_ai.c2pa_generator == "Adobe Firefly 3"


def test_layer0_quality_profiler_detects_blur_low_res_compression_and_screenshot() -> None:
    crisp = _make_textured_image((512, 512))
    q_crisp = profile_image_quality(crisp)
    assert not q_crisp.is_low_resolution
    assert q_crisp.blur_score > 0.70

    # Low resolution < 256px
    tiny = crisp.resize((160, 160), Image.Resampling.BILINEAR)
    q_tiny = profile_image_quality(tiny)
    assert q_tiny.is_low_resolution is True

    # Heavy JPEG compression at quality=8
    jpeg_buf = io.BytesIO()
    crisp.save(jpeg_buf, format="JPEG", quality=8)
    jpeg_bytes = jpeg_buf.getvalue()
    jpeg_img = Image.open(io.BytesIO(jpeg_bytes))
    q_heavy = profile_image_quality(jpeg_img, encoded_bytes_len=len(jpeg_bytes))
    assert q_heavy.compression_severity in {CompressionSeverity.MODERATE, CompressionSeverity.HEAVY}

    # Flat UI screenshot graphic heuristic
    ui = np.full((300, 400, 3), 24, dtype=np.uint8)
    ui[20:80, 20:380] = (17, 17, 20)
    ui[110:260, 30:190] = (16, 185, 129)
    q_ui = profile_image_quality(Image.fromarray(ui, mode="RGB"))
    assert q_ui.is_screenshot_or_graphic is True


def test_sdk_model_registry_mock_profile(monkeypatch) -> None:
    monkeypatch.setenv("VERILENS_COMPUTE_PROFILE", "mock")
    settings = VeriLensSettings()
    registry = ModelRegistry(settings=settings)
    registry.warmup(modality="image")

    img_detectors = registry.get_image_detectors()
    assert len(img_detectors) == 4
    img = _make_textured_image((320, 320))
    qual = profile_image_quality(img)

    outputs = []
    for entry in img_detectors:
        assert entry.detector is not None
        out = entry.detector.predict(
            img,
            qual,
            enable_tta=True,
            context={"filename_hint": "flux_demo.png", "force_faces": True},
        )
        outputs.append(out)
        heat = entry.detector.explain(img)
        assert heat is not None and heat.heatmap.shape == (64, 64)

    assert all(o.status == "success" for o in outputs)
    assert all(len(o.tta_scores) == 3 for o in outputs)
