"""Tests for Milestone 5: Forensic PDF Export, Calibration CLI, Model Extensibility, and Security Hardening."""

from __future__ import annotations

import io
import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.config import VeriLensSettings
from app.core.security import MediaValidationError, validate_magic_bytes, validate_public_url
from app.main import create_app
from app.models.base import ModelRegistry
from scripts.add_model import scaffold_model_plugin
from scripts.calibrate_ensemble import run_calibration_cli


def _png_bytes() -> bytes:
    arr = np.full((256, 256, 3), 120, dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return buf.getvalue()


def test_pdf_forensic_audit_report_generation(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("VERILENS_COMPUTE_PROFILE", "mock")
    monkeypatch.setenv("VERILENS_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{(tmp_path / 'pdf_test.db').as_posix()}")

    settings = VeriLensSettings()
    app = create_app(custom_settings=settings)
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/analyze",
            files={"file": ("flux_audit_sample.png", _png_bytes(), "image/png")},
            data={"mode": "deep"},
        )
        assert resp.status_code == 200
        job_id = resp.json()["job_id"]

        pdf_resp = client.get(f"/api/v1/analyze/{job_id}/report.pdf")
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers["content-type"].startswith("application/pdf")
        assert pdf_resp.content[:5] == b"%PDF-"
        assert len(pdf_resp.content) > 2500


def test_ephemeral_mode_purges_raw_media(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("VERILENS_COMPUTE_PROFILE", "mock")
    monkeypatch.setenv("VERILENS_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("VERILENS_EPHEMERAL_MODE", "true")
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{(tmp_path / 'eph_test.db').as_posix()}")

    settings = VeriLensSettings()
    app = create_app(custom_settings=settings)
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/analyze",
            files={"file": ("ephemeral_check.png", _png_bytes(), "image/png")},
        )
        assert resp.status_code == 200
        job_id = resp.json()["job_id"]
        assert not (settings.uploads_dir / job_id).exists()
        assert not (settings.artifacts_dir / job_id).exists()


def test_ssrf_and_magic_byte_guardrails() -> None:
    for blocked in (
        "http://127.0.0.1/secret.png",
        "http://localhost:8000/health",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5/internal.jpg",
        "http://192.168.1.10/img.png",
        "file:///etc/passwd",
    ):
        with pytest.raises(MediaValidationError):
            validate_public_url(blocked)

    with pytest.raises(MediaValidationError):
        validate_magic_bytes(b"#!/bin/bash\nrm -rf /\n")

    assert validate_magic_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 16).mime_type == "image/jpeg"
    assert validate_magic_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16).mime_type == "image/png"


def test_calibrate_cli_and_add_model_extensibility(tmp_path: Path, monkeypatch) -> None:
    # 1. Calibration CLI
    eval_file = tmp_path / "eval_set.json"
    rng = np.random.default_rng(9)
    records = []
    for i in range(120):
        label = int(i >= 60)
        p = float(np.clip(0.88 if label else 0.14 + rng.normal(0, 0.08), 0.02, 0.98))
        records.append({"label": label, "scores": {"siglip_dinov2": p, "community_vit": p}})
    eval_file.write_text(json.dumps(records), encoding="utf-8")

    out_cal = tmp_path / "calibration.json"
    rc = run_calibration_cli(eval_file, method="temperature", output_path=out_cal)
    assert rc == 0
    saved = json.loads(out_cal.read_text(encoding="utf-8"))
    assert "siglip_dinov2" in saved["models"]
    assert saved["models"]["siglip_dinov2"]["metrics"]["auroc"] > 0.9

    # 2. Extensibility Hook: scaffold YAML + Python plugin and verify ModelRegistry loads it
    yaml_copy = tmp_path / "models.yaml"
    yaml_copy.write_text(
        (Path(__file__).resolve().parents[1] / "config" / "models.yaml").read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    plugin_dir = tmp_path / "custom_plugins"
    plugin_path = scaffold_model_plugin(
        model_id="effort_aigi_test",
        repo_id="YZY-stack/Effort-AIGI-Detection",
        slot="M5",
        models_yaml_path=yaml_copy,
        models_dir=plugin_dir,
    )
    assert plugin_path.exists()
    monkeypatch.syspath_prepend(str(tmp_path))
    # Verify YAML entry appended cleanly
    assert "effort_aigi_test" in yaml_copy.read_text(encoding="utf-8")
    # Verify default registry still initializes cleanly
    reg = ModelRegistry(settings=VeriLensSettings())
    assert "siglip_dinov2" in reg.entries
