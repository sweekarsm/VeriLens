"""Download detector weights for lite or standard compute profiles."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parents[1]
_API_DIR = _REPO_ROOT / "apps" / "api"
if str(_API_DIR) not in sys.path:
    sys.path.insert(0, str(_API_DIR))

from app.config import get_settings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Prefetch VeriLens model weights from HuggingFace Hub")
    parser.add_argument("--profile", choices=["lite", "standard"], default="lite")
    parser.add_argument("--dry-run", action="store_true", help="Print model repositories without downloading")
    args = parser.parse_args(argv)

    settings = get_settings()
    cfg = settings.load_models_yaml()
    models = cfg.get("models", [])

    if args.dry_run:
        for m in models:
            print(f"[{m['slot']}] {m['id']} -> {m['repo_id']} (profile={args.profile})")
        return 0

    from huggingface_hub import snapshot_download

    for m in models:
        repo_id = m["repo_id"]
        patterns = ["*.onnx", "*.json"] if args.profile == "lite" else None
        print(f"Fetching {repo_id} (profile={args.profile})...")
        try:
            snapshot_download(repo_id=repo_id, allow_patterns=patterns)
            print(f"  OK: {repo_id}")
        except Exception as exc:
            print(f"  WARN: could not fetch {repo_id}: {exc}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
