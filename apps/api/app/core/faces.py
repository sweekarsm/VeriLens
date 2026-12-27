"""Shared face detection and 1.3x aligned cropping for Layer 1 M3 and Layer 2 Track A."""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from app.schemas.forensic import FaceBox


def detect_faces(image: Image.Image, *, weights_dir: Path | None = None) -> list[FaceBox]:
    """Detect faces using SCRFD / YuNet when weights exist, else Haar/skin geometry fallback."""
    rgb = np.asarray(image.convert("RGB"))
    h_img, w_img = rgb.shape[:2]

    # 1. Optional InsightFace SCRFD if installed and locally cached
    # (Kept strictly opt-in / cached so startup never hangs downloading weights)
    if weights_dir is not None:
        yunet_path = weights_dir / "face_detection_yunet_2023mar.onnx"
        if yunet_path.exists() and hasattr(cv2, "FaceDetectorYN"):
            try:
                bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
                det = cv2.FaceDetectorYN.create(str(yunet_path), "", (w_img, h_img), 0.72, 0.3, 10)
                _, faces = det.detect(bgr)
                if faces is not None and len(faces) > 0:
                    out: list[FaceBox] = []
                    for idx, row in enumerate(faces[:6], start=1):
                        x, y, bw, bh = int(row[0]), int(row[1]), int(row[2]), int(row[3])
                        conf = float(row[14]) if len(row) > 14 else 0.9
                        out.append(
                            FaceBox(
                                track_id=f"Face_{idx}",
                                bbox=[max(0, x), max(0, y), max(1, bw), max(1, bh)],
                                fake_prob=0.5,
                                confidence=round(conf, 4),
                            )
                        )
                    return out
            except Exception:
                pass

    # 2. CascadeClassifier if OpenCV build ships Haar cascades
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    cascade_cls = getattr(cv2, "CascadeClassifier", None)
    cascade_dir = getattr(getattr(cv2, "data", None), "haarcascades", "")
    if cascade_cls is not None and cascade_dir:
        clf = cascade_cls(cascade_dir + "haarcascade_frontalface_default.xml")
        if not clf.empty():
            min_side = max(24, min(h_img, w_img) // 10)
            rects = clf.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=5, minSize=(min_side, min_side))
            if len(rects) > 0:
                return [
                    FaceBox(
                        track_id=f"Face_{idx}",
                        bbox=[int(x), int(y), int(w), int(h)],
                        fake_prob=0.5,
                        confidence=0.9,
                    )
                    for idx, (x, y, w, h) in enumerate(rects[:6], start=1)
                ]

    # 3. Skin-tone portrait region fallback for headless OpenCV environments
    ycrcb = cv2.cvtColor(rgb, cv2.COLOR_RGB2YCrCb)
    skin_mask = cv2.inRange(ycrcb, np.array([45, 134, 80]), np.array([240, 172, 126]))
    kernel = np.ones((5, 5), np.uint8)
    skin_mask = cv2.morphologyEx(skin_mask, cv2.MORPH_OPEN, kernel)
    contours, _ = cv2.findContours(skin_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    min_area = max(600, int(0.02 * w_img * h_img))
    max_area = int(0.65 * w_img * h_img)
    kept: list[tuple[int, int, int, int]] = []
    scored_candidates: list[tuple[float, tuple[int, int, int, int]]] = []
    for c in contours:
        area = float(cv2.contourArea(c))
        if not (min_area <= area <= max_area):
            continue
        x, y, bw, bh = cv2.boundingRect(c)
        aspect = bw / max(1.0, float(bh))
        solidity = area / max(1.0, float(bw * bh))
        roi_gray = gray[y : y + bh, x : x + bw]
        contrast = float(np.std(roi_gray)) if roi_gray.size else 0.0
        if 0.55 <= aspect <= 1.45 and solidity >= 0.52 and contrast >= 14.0:
            scored_candidates.append((area, (x, y, bw, bh)))

    scored_candidates.sort(key=lambda item: item[0], reverse=True)
    for _, (x, y, bw, bh) in scored_candidates:
        # Suppress nested / heavily overlapping boxes inside a larger detected face
        contained = False
        for kx, ky, kw, kh in kept:
            ix0, iy0 = max(x, kx), max(y, ky)
            ix1, iy1 = min(x + bw, kx + kw), min(y + bh, ky + kh)
            if ix1 > ix0 and iy1 > iy0:
                inter = (ix1 - ix0) * (iy1 - iy0)
                if inter / max(1, bw * bh) > 0.45:
                    contained = True
                    break
        if not contained:
            kept.append((x, y, bw, bh))
        if len(kept) >= 4:
            break

    return [
        FaceBox(
            track_id=f"Face_{idx}",
            bbox=[int(x), int(y), int(bw), int(bh)],
            fake_prob=0.5,
            confidence=0.75,
        )
        for idx, (x, y, bw, bh) in enumerate(kept, start=1)
    ]


def crop_aligned_face(image: Image.Image, bbox: list[int], margin: float = 1.3) -> Image.Image:
    """Crop a face bounding box [x, y, w, h] expanded by 1.3x margin, clamped to image bounds."""
    w_img, h_img = image.size
    x, y, bw, bh = bbox
    cx = x + bw / 2.0
    cy = y + bh / 2.0
    side = max(bw, bh) * margin
    x0 = max(0, int(round(cx - side / 2.0)))
    y0 = max(0, int(round(cy - side / 2.0)))
    x1 = min(w_img, int(round(cx + side / 2.0)))
    y1 = min(h_img, int(round(cy + side / 2.0)))
    if x1 <= x0 or y1 <= y0:
        return image
    return image.crop((x0, y0, x1, y1))
