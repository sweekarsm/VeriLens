"""Calibration CLI utility fitting optimal per-model temperature or isotonic curves."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Allow invoking script directly from repo root
_REPO_ROOT = Path(__file__).resolve().parents[1]
_API_DIR = _REPO_ROOT / "apps" / "api"
if str(_API_DIR) not in sys.path:
    sys.path.insert(0, str(_API_DIR))

from app.config import VeriLensSettings, get_settings
from app.core.calibration import fit_model_calibration, load_calibration_config, save_calibration_config
from app.core.quality import profile_image_quality
from app.models.base import ModelRegistry
from PIL import Image


def _load_eval_records(dataset_path: Path) -> tuple[dict[str, list[float]], dict[str, list[int]]]:
    """Load pre-scored JSON/JSONL records OR evaluate real/fake image directories."""
    scores_by_model: dict[str, list[float]] = {}
    labels_by_model: dict[str, list[int]] = {}

    if dataset_path.is_file():
        text = dataset_path.read_text(encoding="utf-8").strip()
        records: list[dict[str, Any]]
        if dataset_path.suffix.lower() == ".jsonl":
            records = [json.loads(line) for line in text.splitlines() if line.strip()]
        else:
            parsed = json.loads(text)
            records = parsed if isinstance(parsed, list) else parsed.get("records", [])

        for rec in records:
            label = int(rec["label"])
            for mid, prob in (rec.get("scores") or {}).items():
                if prob is None:
                    continue
                scores_by_model.setdefault(mid, []).append(float(prob))
                labels_by_model.setdefault(mid, []).append(label)
        return scores_by_model, labels_by_model

    if dataset_path.is_dir():
        settings = get_settings()
        registry = ModelRegistry(settings=settings)
        registry.warmup(modality="image")
        for cls_name, label in (("real", 0), ("fake", 1)):
            sub = dataset_path / cls_name
            if not sub.is_dir():
                continue
            for img_path in sorted(sub.iterdir()):
                if img_path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                    continue
                img = Image.open(img_path).convert("RGB")
                qual = profile_image_quality(img)
                for entry in registry.get_image_detectors(only_enabled=True):
                    if entry.detector is None:
                        continue
                    out = entry.detector.predict(img, qual, context={"filename_hint": img_path.name})
                    if out.status == "success" and out.raw_score is not None:
                        scores_by_model.setdefault(entry.spec["id"], []).append(float(out.raw_score))
                        labels_by_model.setdefault(entry.spec["id"], []).append(label)
        return scores_by_model, labels_by_model

    raise FileNotFoundError(f"Evaluation dataset path not found: {dataset_path}")


def run_calibration_cli(
    dataset_path: Path,
    *,
    method: str = "temperature",
    output_path: Path | None = None,
) -> int:
    settings: VeriLensSettings = get_settings()
    cal_path = output_path or settings.calibration_config_path
    cfg = load_calibration_config(cal_path) if cal_path.exists() else {"version": "1.0", "fusion": {}, "models": {}}

    scores_by_model, labels_by_model = _load_eval_records(dataset_path)
    if not scores_by_model:
        print("No evaluation samples found.", file=sys.stderr)
        return 1

    print(f"Calibrating {len(scores_by_model)} model(s) using method={method!r}...")
    cfg.setdefault("models", {})
    for model_id, raw_probs in sorted(scores_by_model.items()):
        labels = labels_by_model[model_id]
        params, raw_m, cal_m = fit_model_calibration(raw_probs, labels, method=method)
        cfg["models"][model_id] = params.to_dict()
        print(
            f"  [{model_id}] n={len(raw_probs)} | T={params.temperature:.3f} | "
            f"ECE {raw_m['ece']:.4f}->{cal_m['ece']:.4f} | Brier {cal_m['brier_score']:.4f} | "
            f"AUROC {cal_m['auroc']:.4f} | FPR@95TPR {cal_m['fpr_at_95_tpr']:.4f}"
        )

    cfg["updated_at"] = datetime.now(timezone.utc).isoformat()
    save_calibration_config(cal_path, cfg)
    print(f"Saved calibrated parameters to {cal_path}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fit VeriLens per-model probability calibration")
    parser.add_argument("--dataset", required=True, help="Path to evaluation JSON/JSONL or directory with real/ and fake/")
    parser.add_argument("--method", choices=["temperature", "isotonic"], default="temperature")
    parser.add_argument("--output", default=None, help="Output calibration JSON path")
    args = parser.parse_args(argv)
    out = Path(args.output) if args.output else None
    return run_calibration_cli(Path(args.dataset), method=args.method, output_path=out)


if __name__ == "__main__":
    sys.exit(main())
