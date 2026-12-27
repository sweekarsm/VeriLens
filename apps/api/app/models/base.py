"""Unified detector SDK and YAML-driven pluggable model registry."""

from __future__ import annotations

import importlib
import logging
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

from PIL import Image

from app.config import VeriLensSettings, get_settings
from app.schemas.forensic import (
    ComputeProfile,
    DetectorOutput,
    HeatmapArtifact,
    QualityProfile,
)

logger = logging.getLogger(__name__)


class BaseImageDetector(ABC):
    """Unified SDK contract implemented by all VeriLens Layer 1 image detectors."""

    def __init__(
        self,
        model_id: str,
        slot: str,
        display_name: str,
        profile: ComputeProfile,
        config: dict[str, Any] | None = None,
    ) -> None:
        self.model_id = model_id
        self.slot = slot
        self.display_name = display_name
        self.profile = profile
        self.config = config or {}
        self.loaded: bool = False
        self.healthy: bool = True
        self._latencies_ms: list[int] = []

    @abstractmethod
    def load(self) -> None:
        """Load model weights or ONNX session for the active compute profile."""

    @abstractmethod
    def predict(
        self,
        image: Image.Image,
        quality_profile: QualityProfile,
        *,
        enable_tta: bool = False,
        context: dict[str, Any] | None = None,
    ) -> DetectorOutput:
        """Run inference on an RGB PIL image and return raw score & telemetry."""

    def explain(self, image: Image.Image) -> HeatmapArtifact | None:
        """Optionally return a pixel/patch manipulation heatmap artifact."""
        return None

    def ensure_loaded(self) -> None:
        """Lazy-load once with explicit timing and health tracking."""
        if not self.loaded:
            t0 = time.perf_counter()
            self.load()
            self.loaded = True
            elapsed = int((time.perf_counter() - t0) * 1000)
            logger.info("Loaded detector %s (%s) in %d ms", self.model_id, self.profile.value, elapsed)

    def record_latency(self, latency_ms: int) -> None:
        self._latencies_ms.append(latency_ms)
        if len(self._latencies_ms) > 50:
            self._latencies_ms.pop(0)

    @property
    def avg_latency_ms(self) -> float:
        if not self._latencies_ms:
            return 0.0
        return round(sum(self._latencies_ms) / len(self._latencies_ms), 1)


class BaseVideoDetector(ABC):
    """Unified SDK contract implemented by Layer 2 video tracklet detectors."""

    def __init__(
        self,
        model_id: str,
        slot: str,
        display_name: str,
        profile: ComputeProfile,
        config: dict[str, Any] | None = None,
    ) -> None:
        self.model_id = model_id
        self.slot = slot
        self.display_name = display_name
        self.profile = profile
        self.config = config or {}
        self.loaded: bool = False
        self.healthy: bool = True
        self._latencies_ms: list[int] = []

    @abstractmethod
    def load(self) -> None:
        """Load video detector weights or runtime session."""

    @abstractmethod
    def predict_tracklet(
        self,
        face_crops: list[Image.Image],
        quality_profile: QualityProfile,
        *,
        context: dict[str, Any] | None = None,
    ) -> DetectorOutput:
        """Score a sequence of aligned face crops belonging to one persistent tracklet."""

    def ensure_loaded(self) -> None:
        if not self.loaded:
            self.load()
            self.loaded = True

    def record_latency(self, latency_ms: int) -> None:
        self._latencies_ms.append(latency_ms)
        if len(self._latencies_ms) > 50:
            self._latencies_ms.pop(0)

    @property
    def avg_latency_ms(self) -> float:
        if not self._latencies_ms:
            return 0.0
        return round(sum(self._latencies_ms) / len(self._latencies_ms), 1)


@dataclass(slots=True)
class RegisteredModel:
    """Runtime entry pairing YAML config metadata with an instantiated detector."""

    spec: dict[str, Any]
    detector: BaseImageDetector | BaseVideoDetector | None = None
    enabled: bool = True
    threshold: float = 0.50
    base_weight: float = 0.25
    load_error: str | None = None


def _import_symbol(dotted_path: str) -> type[Any]:
    module_name, _, symbol_name = dotted_path.rpartition(".")
    if not module_name:
        raise ImportError(f"Invalid dotted class path: {dotted_path!r}")
    module = importlib.import_module(module_name)
    return getattr(module, symbol_name)


@dataclass
class ModelRegistry:
    """Loads detector plugins declaratively from config/models.yaml."""

    settings: VeriLensSettings = field(default_factory=get_settings)
    fusion_mode: str = "quality_aware_log_odds"
    default_timeout_sec: float = 15.0
    entries: dict[str, RegisteredModel] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if not self.entries:
            self.reload_from_config()

    def reload_from_config(self) -> None:
        raw_cfg = self.settings.load_models_yaml()
        self.fusion_mode = raw_cfg.get("default_fusion_mode", "quality_aware_log_odds")
        self.default_timeout_sec = float(
            raw_cfg.get("default_timeout_sec", self.settings.model_timeout_sec)
        )
        profile = ComputeProfile(self.settings.compute_profile)

        self.entries.clear()
        for spec in raw_cfg.get("models", []):
            model_id = spec["id"]
            class_path = (
                spec.get("mock_class")
                if profile == ComputeProfile.MOCK and spec.get("mock_class")
                else spec.get("plugin_class")
            )
            detector: BaseImageDetector | BaseVideoDetector | None = None
            load_error: str | None = None
            try:
                if not class_path:
                    raise ImportError(f"No plugin_class configured for {model_id}")
                cls = _import_symbol(class_path)
                detector = cls(
                    model_id=model_id,
                    slot=spec.get("slot", ""),
                    display_name=spec.get("display_name", model_id),
                    profile=profile,
                    config=spec,
                )
            except Exception as exc:  # pragma: no cover - defensive during milestone bootstrap
                load_error = str(exc)
                logger.warning("Failed to instantiate detector %s (%s): %s", model_id, class_path, exc)

            self.entries[model_id] = RegisteredModel(
                spec=spec,
                detector=detector,
                enabled=bool(spec.get("enabled", True)),
                threshold=float(spec.get("threshold", 0.50)),
                base_weight=float(spec.get("base_weight", 0.25)),
                load_error=load_error,
            )

    def get_image_detectors(self, *, only_enabled: bool = True) -> list[RegisteredModel]:
        return [
            entry
            for entry in self.entries.values()
            if entry.spec.get("modality", "image") == "image"
            and (not only_enabled or entry.enabled)
        ]

    def get_video_detectors(self, *, only_enabled: bool = True) -> list[RegisteredModel]:
        return [
            entry
            for entry in self.entries.values()
            if entry.spec.get("modality") == "video"
            and (not only_enabled or entry.enabled)
        ]

    def warmup(self, *, modality: str | None = None) -> None:
        for entry in self.entries.values():
            if not entry.enabled or entry.detector is None:
                continue
            if modality and entry.spec.get("modality") != modality:
                continue
            try:
                entry.detector.ensure_loaded()
            except Exception as exc:
                entry.load_error = str(exc)
                entry.detector.healthy = False
                logger.error("Warmup failed for %s: %s", entry.spec["id"], exc)
