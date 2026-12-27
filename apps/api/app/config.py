"""Runtime settings and configuration loaders for VeriLens."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

# Resolve repository root cleanly regardless of working directory
_DEFAULT_ROOT = Path(__file__).resolve().parents[3]


def _resolve_repo_root() -> Path:
    env_root = os.getenv("VERILENS_ROOT")
    if env_root:
        return Path(env_root).resolve()
    return _DEFAULT_ROOT


@dataclass(slots=True)
class VeriLensSettings:
    """Central runtime configuration derived from environment variables and config files."""

    repo_root: Path = field(default_factory=_resolve_repo_root)
    compute_profile: str = field(
        default_factory=lambda: os.getenv("VERILENS_COMPUTE_PROFILE", "lite").strip().lower()
    )
    database_url: str = field(default="")
    artifacts_dir: Path = field(default_factory=lambda: Path())
    uploads_dir: Path = field(default_factory=lambda: Path())
    models_config_path: Path = field(default_factory=lambda: Path())
    calibration_config_path: Path = field(default_factory=lambda: Path())
    media_retention_hours: int = field(
        default_factory=lambda: int(os.getenv("MEDIA_RETENTION_HOURS", "24"))
    )
    ephemeral_mode: bool = field(
        default_factory=lambda: os.getenv("VERILENS_EPHEMERAL_MODE", "false").lower()
        in {"1", "true", "yes"}
    )
    max_image_bytes: int = 25 * 1024 * 1024
    max_video_bytes: int = 250 * 1024 * 1024
    model_timeout_sec: float = float(os.getenv("VERILENS_MODEL_TIMEOUT_SEC", "15.0"))

    def __post_init__(self) -> None:
        if self.compute_profile not in {"mock", "lite", "standard"}:
            raise ValueError(
                f"Invalid VERILENS_COMPUTE_PROFILE={self.compute_profile!r}; "
                "expected 'mock', 'lite', or 'standard'."
            )
        data_dir = Path(os.getenv("VERILENS_DATA_DIR", str(self.repo_root / "data")))
        if not self.database_url:
            default_db = (data_dir / "verilens.db").as_posix()
            self.database_url = os.getenv("DATABASE_URL", f"sqlite+aiosqlite:///{default_db}")
        if self.artifacts_dir == Path():
            self.artifacts_dir = Path(
                os.getenv("VERILENS_ARTIFACTS_DIR", str(data_dir / "artifacts"))
            )
        if self.uploads_dir == Path():
            self.uploads_dir = Path(
                os.getenv("VERILENS_UPLOADS_DIR", str(data_dir / "uploads"))
            )
        if self.models_config_path == Path():
            self.models_config_path = Path(
                os.getenv("VERILENS_MODELS_CONFIG", str(self.repo_root / "config" / "models.yaml"))
            )
        if self.calibration_config_path == Path():
            self.calibration_config_path = Path(
                os.getenv(
                    "VERILENS_CALIBRATION_CONFIG",
                    str(self.repo_root / "config" / "calibration.json"),
                )
            )

    def ensure_directories(self) -> None:
        """Create local data, upload, and artifact directories if missing."""
        self.artifacts_dir.mkdir(parents=True, exist_ok=True)
        self.uploads_dir.mkdir(parents=True, exist_ok=True)

    def load_models_yaml(self) -> dict[str, Any]:
        """Load the declarative model registry YAML."""
        with self.models_config_path.open("r", encoding="utf-8") as fh:
            data = yaml.safe_load(fh) or {}
        return data

    def load_calibration_json(self) -> dict[str, Any]:
        """Load calibration scalars, isotonic tables, and fusion thresholds."""
        with self.calibration_config_path.open("r", encoding="utf-8") as fh:
            return json.load(fh)


def get_settings() -> VeriLensSettings:
    """Return fresh settings reflecting current environment overrides."""
    return VeriLensSettings()
