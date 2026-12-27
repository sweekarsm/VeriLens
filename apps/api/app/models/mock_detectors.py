"""Deterministic mock detectors for fast CI, unit tests, and UI development."""

from __future__ import annotations

import hashlib
from typing import Any

import cv2
import numpy as np
from PIL import Image

from app.models.base import BaseImageDetector, BaseVideoDetector
from app.schemas.forensic import (
    ComputeProfile,
    DetectorOutput,
    FaceBox,
    HeatmapArtifact,
    QualityProfile,
)


def _stable_unit_hash(payload: bytes, salt: str) -> float:
    digest = hashlib.sha256(salt.encode("utf-8") + b":" + payload).digest()
    val = int.from_bytes(digest[:8], "big")
    return val / float(2**64 - 1)


def _image_fingerprint_bytes(image: Image.Image) -> bytes:
    thumb = image.convert("RGB").resize((32, 32), Image.Resampling.BILINEAR)
    return thumb.tobytes()


def _detect_faces_fast(image: Image.Image) -> list[FaceBox]:
    """Detect faces safely via OpenCV CascadeClassifier when available, else skin/portrait heuristic."""
    rgb = np.asarray(image.convert("RGB"))
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    cascade_cls = getattr(cv2, "CascadeClassifier", None)
    cascade_dir = getattr(getattr(cv2, "data", None), "haarcascades", "")
    boxes: list[FaceBox] = []
    if cascade_cls is not None and cascade_dir:
        clf = cascade_cls(cascade_dir + "haarcascade_frontalface_default.xml")
        if not clf.empty():
            min_side = max(24, min(gray.shape[:2]) // 10)
            rects = clf.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=4, minSize=(min_side, min_side))
            for idx, (x, y, w, h) in enumerate(rects[:4], start=1):
                boxes.append(
                    FaceBox(
                        track_id=f"Face_{idx}",
                        bbox=[int(x), int(y), int(w), int(h)],
                        fake_prob=0.5,
                        confidence=0.9,
                    )
                )
            return boxes

    # Lightweight YCrCb skin-region fallback for headless OpenCV builds without Haar cascades
    ycrcb = cv2.cvtColor(rgb, cv2.COLOR_RGB2YCrCb)
    skin_mask = cv2.inRange(ycrcb, np.array([40, 133, 77]), np.array([245, 173, 127]))
    kernel = np.ones((5, 5), np.uint8)
    skin_mask = cv2.morphologyEx(skin_mask, cv2.MORPH_OPEN, kernel)
    contours, _ = cv2.findContours(skin_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    h_img, w_img = gray.shape[:2]
    min_area = max(400, int(0.015 * w_img * h_img))
    candidates = [cv2.boundingRect(c) for c in contours if cv2.contourArea(c) >= min_area]
    candidates.sort(key=lambda r: r[2] * r[3], reverse=True)
    for idx, (x, y, w, h) in enumerate(candidates[:4], start=1):
        aspect = w / max(1.0, float(h))
        if 0.5 <= aspect <= 1.8:
            boxes.append(
                FaceBox(
                    track_id=f"Face_{idx}",
                    bbox=[int(x), int(y), int(w), int(h)],
                    fake_prob=0.5,
                    confidence=0.78,
                )
            )
    return boxes


class _BaseMockImageDetector(BaseImageDetector):
    """Shared deterministic mock behavior parameterized by slot bias & sensitivity."""

    slot_offset: float = 0.0
    latency_range: tuple[int, int] = (14, 38)

    def load(self) -> None:
        self.healthy = True

    def _base_signal(self, image: Image.Image, context: dict[str, Any] | None) -> float:
        ctx = context or {}
        if "mock_raw_scores" in ctx and self.model_id in ctx["mock_raw_scores"]:
            return float(np.clip(ctx["mock_raw_scores"][self.model_id], 0.01, 0.99))

        ai_tags = ctx.get("ai_metadata_tags") or {}
        c2pa_status = ctx.get("c2pa_status", "C2PA_ABSENT")
        hint = str(ctx.get("filename_hint", "")).lower()

        if c2pa_status == "C2PA_AI_DISCLOSED" or ai_tags:
            anchor = 0.91
        elif c2pa_status == "C2PA_VERIFIED_CAMERA":
            anchor = 0.09
        elif any(tok in hint for tok in ("flux", "midjourney", "sora", "synthetic", "fake", "ai_")):
            anchor = 0.89
        elif any(tok in hint for tok in ("splice", "photoshop", "inpaint")):
            anchor = 0.84 if self.slot in {"M4", "M2"} else 0.42
        elif any(tok in hint for tok in ("real", "camera", "authentic", "whatsapp")):
            anchor = 0.14
        else:
            fp = _image_fingerprint_bytes(image)
            anchor = 0.12 + 0.76 * _stable_unit_hash(fp, "global")

        fp = _image_fingerprint_bytes(image)
        jitter = (_stable_unit_hash(fp, self.model_id) - 0.5) * 0.10
        return float(np.clip(anchor + self.slot_offset + jitter, 0.02, 0.98))

    def predict(
        self,
        image: Image.Image,
        quality_profile: QualityProfile,
        *,
        enable_tta: bool = False,
        context: dict[str, Any] | None = None,
    ) -> DetectorOutput:
        self.ensure_loaded()
        ctx = context or {}
        fp = _image_fingerprint_bytes(image)
        score = self._base_signal(image, ctx)

        faces = ctx.get("face_boxes")
        if faces is None:
            faces = _detect_faces_fast(image)

        # If model requires faces and none are detected, surface skipped output cleanly
        if self.config.get("requires_face", False) and not faces and not ctx.get("force_faces"):
            return DetectorOutput(
                model_id=self.model_id,
                slot=self.slot,
                raw_score=None,
                confidence=0.0,
                latency_ms=6,
                status="skipped",
                faces_detected=0,
                face_boxes=[],
                metadata={"reason": "no_faces_detected"},
            )

        updated_faces = [
            FaceBox(
                track_id=f.track_id,
                bbox=f.bbox,
                fake_prob=round(float(np.clip(score + (idx * 0.02 - 0.01), 0.01, 0.99)), 4),
                confidence=f.confidence,
            )
            for idx, f in enumerate(faces)
        ]

        tta_scores: list[float] = []
        if enable_tta:
            for tag in ("orig", "hflip", "scale95"):
                delta = (_stable_unit_hash(fp, f"{self.model_id}:{tag}") - 0.5) * 0.06
                tta_scores.append(round(float(np.clip(score + delta, 0.01, 0.99)), 4))

        low, high = self.latency_range
        latency = int(low + _stable_unit_hash(fp, f"{self.model_id}:lat") * (high - low))
        self.record_latency(latency)

        return DetectorOutput(
            model_id=self.model_id,
            slot=self.slot,
            raw_score=round(score, 4),
            confidence=round(float(np.clip(0.95 - 0.25 * abs(score - 0.5), 0.55, 0.98)), 4),
            latency_ms=latency,
            status="success",
            faces_detected=len(updated_faces),
            face_boxes=updated_faces,
            tta_scores=tta_scores,
            metadata={"profile": ComputeProfile.MOCK.value},
        )

    def explain(self, image: Image.Image) -> HeatmapArtifact:
        w, h = image.size
        grid_w, grid_h = 64, 64
        yy, xx = np.mgrid[0:grid_h, 0:grid_w]
        fp = _image_fingerprint_bytes(image)
        cx = 16 + _stable_unit_hash(fp, f"{self.model_id}:cx") * 32
        cy = 16 + _stable_unit_hash(fp, f"{self.model_id}:cy") * 32
        blob = np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / (2.0 * 11.0**2)))
        rgb = np.asarray(image.convert("RGB").resize((grid_w, grid_h)), dtype=np.float32) / 255.0
        high_freq = np.abs(cv2.Laplacian(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY), cv2.CV_32F))
        if float(high_freq.max()) > 1e-6:
            high_freq = high_freq / float(high_freq.max())
        heat = np.clip(0.65 * blob + 0.35 * high_freq, 0.0, 1.0).astype(np.float32)
        return HeatmapArtifact(
            model_id=self.model_id,
            kind=f"{self.slot.lower()}_attention_map",
            width=w,
            height=h,
            heatmap=heat,
            description=f"Deterministic synthetic saliency map for {self.display_name}",
        )


class MockSigLIPDinoV2Detector(_BaseMockImageDetector):
    slot_offset = 0.01
    latency_range = (18, 36)


class MockCommunityViTDetector(_BaseMockImageDetector):
    slot_offset = -0.02
    latency_range = (15, 32)


class MockSigLIPFaceDetector(_BaseMockImageDetector):
    slot_offset = 0.02
    latency_range = (14, 28)


class MockTruForPixelDetector(_BaseMockImageDetector):
    slot_offset = -0.03
    latency_range = (10, 24)


class MockGenConViTVideoDetector(BaseVideoDetector):
    """Deterministic mock video face-swap tracklet detector."""

    def load(self) -> None:
        self.healthy = True

    def predict_tracklet(
        self,
        face_crops: list[Image.Image],
        quality_profile: QualityProfile,
        *,
        context: dict[str, Any] | None = None,
    ) -> DetectorOutput:
        self.ensure_loaded()
        ctx = context or {}
        if not face_crops:
            return DetectorOutput(
                model_id=self.model_id,
                slot=self.slot,
                raw_score=None,
                confidence=0.0,
                latency_ms=5,
                status="skipped",
                faces_detected=0,
                metadata={"reason": "empty_tracklet"},
            )
        fp = _image_fingerprint_bytes(face_crops[0])
        hint = str(ctx.get("filename_hint", "")).lower()
        if any(tok in hint for tok in ("face_swap", "deepfake", "swap", "fake")):
            score = 0.92 + (_stable_unit_hash(fp, self.model_id) - 0.5) * 0.06
        elif any(tok in hint for tok in ("real", "authentic")):
            score = 0.11 + (_stable_unit_hash(fp, self.model_id) - 0.5) * 0.06
        else:
            score = 0.25 + 0.65 * _stable_unit_hash(fp, self.model_id)
        score = float(np.clip(score, 0.02, 0.98))
        latency = 22
        self.record_latency(latency)
        return DetectorOutput(
            model_id=self.model_id,
            slot=self.slot,
            raw_score=round(score, 4),
            confidence=0.91,
            latency_ms=latency,
            status="success",
            faces_detected=len(face_crops),
            metadata={"frames_evaluated": len(face_crops), "profile": ComputeProfile.MOCK.value},
        )
