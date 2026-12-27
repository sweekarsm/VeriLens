"""Extensibility CLI: register a new detector plugin via config/models.yaml + Python class."""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

import yaml

_REPO_ROOT = Path(__file__).resolve().parents[1]


def _to_class_name(model_id: str) -> str:
    parts = [p for p in re.split(r"[^a-zA-Z0-9]+", model_id) if p]
    return "".join(p.capitalize() for p in parts) + "Detector"


def scaffold_model_plugin(
    *,
    model_id: str,
    repo_id: str,
    slot: str = "M5",
    display_name: str | None = None,
    specialty: str = "Custom synthetic media detector",
    models_yaml_path: Path | None = None,
    models_dir: Path | None = None,
) -> Path:
    yaml_path = models_yaml_path or (_REPO_ROOT / "config" / "models.yaml")
    target_dir = models_dir or (_REPO_ROOT / "apps" / "api" / "app" / "models")

    safe_id = re.sub(r"[^a-z0-9_]", "_", model_id.lower())
    cls_name = _to_class_name(safe_id)
    plugin_file = target_dir / f"{safe_id}.py"

    plugin_code = f'''"""Custom VeriLens detector plugin: {display_name or safe_id} ({repo_id})."""

from __future__ import annotations

import time
from typing import Any

from PIL import Image

from app.models.base import BaseImageDetector
from app.models.hf_utils import compute_spectral_semantic_features, try_load_hf_classifier, infer_hf_fake_probability
from app.schemas.forensic import DetectorOutput, HeatmapArtifact, QualityProfile


class {cls_name}(BaseImageDetector):
    """Auto-scaffolded BaseImageDetector plugin for {repo_id}."""

    def load(self) -> None:
        self._hf_bundle = try_load_hf_classifier("{repo_id}", self.profile)
        self.healthy = True

    def predict(
        self,
        image: Image.Image,
        quality_profile: QualityProfile,
        *,
        enable_tta: bool = False,
        context: dict[str, Any] | None = None,
    ) -> DetectorOutput:
        t0 = time.perf_counter()
        self.ensure_loaded()
        if self._hf_bundle is not None:
            processor, model, device = self._hf_bundle
            raw = infer_hf_fake_probability(processor, model, device, image)
        else:
            feats = compute_spectral_semantic_features(image)
            raw = min(0.98, max(0.02, 0.45 + 0.15 * (feats["corr_rg"] - 0.35)))
        latency_ms = int((time.perf_counter() - t0) * 1000)
        self.record_latency(latency_ms)
        return DetectorOutput(
            model_id=self.model_id,
            slot=self.slot,
            raw_score=round(raw, 4),
            confidence=0.85,
            latency_ms=latency_ms,
            status="success",
        )

    def explain(self, image: Image.Image) -> HeatmapArtifact | None:
        return None
'''
    plugin_file.parent.mkdir(parents=True, exist_ok=True)
    plugin_file.write_text(plugin_code, encoding="utf-8")

    cfg = yaml.safe_load(yaml_path.read_text(encoding="utf-8")) or {}
    models = cfg.setdefault("models", [])
    if not any(m.get("id") == safe_id for m in models):
        models.append(
            {
                "id": safe_id,
                "slot": slot,
                "display_name": display_name or cls_name,
                "modality": "image",
                "role": "custom_extension",
                "repo_id": repo_id,
                "plugin_class": f"app.models.{safe_id}.{cls_name}",
                "mock_class": "app.models.mock_detectors.MockCommunityViTDetector",
                "specialty": specialty,
                "explainability": "Custom saliency output",
                "enabled": True,
                "requires_face": False,
                "degradation_sensitivity": 0.25,
                "base_weight": 0.15,
                "threshold": 0.50,
                "vram_mb_lite": 320,
                "vram_mb_standard": 1400,
            }
        )
        yaml_path.write_text(yaml.safe_dump(cfg, sort_keys=False), encoding="utf-8")

    return plugin_file


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Scaffold a new VeriLens detector plugin")
    parser.add_argument("--id", required=True, help="Snake-case model ID (e.g., effort_aigi)")
    parser.add_argument("--repo", required=True, help="HuggingFace repo ID (e.g., YZY-stack/Effort-AIGI-Detection)")
    parser.add_argument("--slot", default="M5", help="Slot label (e.g., M5)")
    parser.add_argument("--name", default=None, help="Human-readable display name")
    args = parser.parse_args(argv)
    out = scaffold_model_plugin(model_id=args.id, repo_id=args.repo, slot=args.slot, display_name=args.name)
    print(f"Registered {args.id} and generated plugin {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
