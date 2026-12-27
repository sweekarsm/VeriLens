"""VeriLens CLI entrypoint (verilens calibrate, verilens add-model, etc.)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from app.config import get_settings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="verilens", description="VeriLens Forensics CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    cal_p = sub.add_parser("calibrate", help="Fit per-model calibration parameters on an evaluation dataset")
    cal_p.add_argument("--dataset", required=True, help="Path to evaluation JSON/JSONL or directory")
    cal_p.add_argument("--method", choices=["temperature", "isotonic"], default="temperature")
    cal_p.add_argument("--output", default=None, help="Calibration JSON path (defaults to config/calibration.json)")

    info_p = sub.add_parser("info", help="Print active VeriLens runtime profile and registered models")
    info_p.add_argument("--json", action="store_true", help="Output machine-readable JSON")

    args = parser.parse_args(argv)
    settings = get_settings()

    if args.command == "info":
        models_cfg = settings.load_models_yaml()
        payload = {
            "compute_profile": settings.compute_profile,
            "database_url": settings.database_url,
            "models": [m["id"] for m in models_cfg.get("models", [])],
        }
        if args.json:
            print(json.dumps(payload, indent=2))
        else:
            print(f"Compute profile: {payload['compute_profile']}")
            print(f"Registered models: {', '.join(payload['models'])}")
        return 0

    if args.command == "calibrate":
        from scripts.calibrate_ensemble import run_calibration_cli  # type: ignore

        out_path = Path(args.output) if args.output else settings.calibration_config_path
        return run_calibration_cli(Path(args.dataset), method=args.method, output_path=out_path)

    return 1


if __name__ == "__main__":
    sys.exit(main())
