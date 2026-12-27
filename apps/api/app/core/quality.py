"""Layer 0: Input Quality Profiler computing resolution, blur, compression, and graphic heuristics."""

from __future__ import annotations

import cv2
import numpy as np
from PIL import Image

from app.schemas.forensic import CompressionSeverity, QualityProfile


def _estimate_jpeg_blockiness(gray: np.ndarray) -> float:
    """Measure 8x8 DCT grid boundary discontinuities relative to interior pixel steps."""
    h, w = gray.shape
    if h < 24 or w < 24:
        return 0.0

    arr = gray.astype(np.float32)
    h_diffs = np.abs(np.diff(arr, axis=1))
    v_diffs = np.abs(np.diff(arr, axis=0))

    # 8x8 block borders occur at indices 7, 15, 23, ... in diff arrays
    # Compare against 4x4 half-grid (indices 3, 11, 19, ...) so 4x4 patterns aren't misread as JPEG blocks
    x_border_idx = np.arange(7, h_diffs.shape[1], 8)
    y_border_idx = np.arange(7, v_diffs.shape[0], 8)
    x_half_idx = np.arange(3, h_diffs.shape[1], 8)
    y_half_idx = np.arange(3, v_diffs.shape[0], 8)
    if len(x_border_idx) == 0 or len(y_border_idx) == 0:
        return 0.0

    x_mask = np.zeros(h_diffs.shape[1], dtype=bool)
    x_mask[x_border_idx] = True
    y_mask = np.zeros(v_diffs.shape[0], dtype=bool)
    y_mask[y_border_idx] = True

    border_energy = 0.5 * (
        float(h_diffs[:, x_mask].mean()) + float(v_diffs[y_mask, :].mean())
    )
    interior_energy = 0.5 * (
        float(h_diffs[:, ~x_mask].mean()) + float(v_diffs[~y_mask, :].mean())
    )
    half_energy = (
        0.5 * (float(h_diffs[:, x_half_idx].mean()) + float(v_diffs[y_half_idx, :].mean()))
        if len(x_half_idx) and len(y_half_idx)
        else interior_energy
    )
    baseline = max(interior_energy, half_energy)

    if baseline < 1e-4:
        return 0.0
    ratio = max(0.0, (border_energy - baseline) / max(baseline, 1.5))
    return float(np.clip(ratio / 0.85, 0.0, 1.0))


def _detect_screenshot_or_graphic(rgb: np.ndarray, gray: np.ndarray) -> bool:
    """Detect synthetic UI screenshots / vector graphics via flat-region & histogram sparsity."""
    small = cv2.resize(rgb, (128, 128), interpolation=cv2.INTER_AREA)
    gray_small = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)

    # Large fraction of exact zero gradients (solid UI bars, flat backgrounds)
    dx = np.abs(np.diff(gray_small.astype(np.int16), axis=1))
    dy = np.abs(np.diff(gray_small.astype(np.int16), axis=0))
    flat_ratio = 0.5 * (float((dx == 0).mean()) + float((dy == 0).mean()))

    # Low unique color diversity relative to natural camera sensor noise
    quantized = (small // 4).reshape(-1, 3)
    unique_bins = len(np.unique(quantized, axis=0))
    total_px = quantized.shape[0]
    color_diversity = unique_bins / float(total_px)

    return bool(flat_ratio > 0.68 and color_diversity < 0.08)


def profile_image_quality(
    image: Image.Image,
    *,
    encoded_bytes_len: int | None = None,
) -> QualityProfile:
    """Profile spatial resolution, sharpness, JPEG blockiness, and graphic/screenshot traits."""
    rgb = np.asarray(image.convert("RGB"))
    h, w = rgb.shape[:2]
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    # Smooth saturating transform: ~150+ laplacian variance yields >0.75 sharpness
    blur_score = float(np.clip(1.0 - np.exp(-lap_var / 140.0), 0.0, 1.0))

    blockiness = _estimate_jpeg_blockiness(gray)
    bpp = (encoded_bytes_len * 8.0 / max(1, w * h)) if encoded_bytes_len else None

    # Combine blockiness with very low bits-per-pixel when available
    compression_signal = blockiness
    if bpp is not None and bpp < 0.45:
        compression_signal = max(compression_signal, float(np.clip((0.55 - bpp) / 0.45, 0.0, 1.0)))

    if compression_signal >= 0.62:
        severity = CompressionSeverity.HEAVY
    elif compression_signal >= 0.32:
        severity = CompressionSeverity.MODERATE
    elif compression_signal >= 0.12:
        severity = CompressionSeverity.LOW
    else:
        severity = CompressionSeverity.NONE

    is_low_res = min(w, h) < 256
    is_graphic = _detect_screenshot_or_graphic(rgb, gray)
    critical_failure = min(w, h) < 64 or (min(w, h) < 128 and blur_score < 0.12)

    notes: list[str] = []
    if is_low_res:
        notes.append(f"Low resolution input ({w}x{h} < 256px); spatial artifact cues degraded.")
    if severity in {CompressionSeverity.MODERATE, CompressionSeverity.HEAVY}:
        notes.append(f"{severity.value.capitalize()} compression artifacts detected (blockiness={blockiness:.2f}).")
    if blur_score < 0.25:
        notes.append(f"Significant optical/motion blur detected (blur_score={blur_score:.2f}).")
    if is_graphic:
        notes.append("Input exhibits flat-region / UI screenshot or graphic statistics.")
    if critical_failure:
        notes.append("Critical quality degradation prevents high-confidence forensic attribution.")

    return QualityProfile(
        resolution=[int(w), int(h)],
        is_low_resolution=is_low_res,
        blur_score=round(blur_score, 4),
        laplacian_variance=round(lap_var, 2),
        jpeg_blockiness=round(blockiness, 4),
        compression_severity=severity,
        is_screenshot_or_graphic=is_graphic,
        critical_quality_failure=critical_failure,
        notes=notes,
    )


def profile_video_quality(
    frames: list[Image.Image],
    *,
    file_size_bytes: int | None = None,
    duration_sec: float = 0.0,
    fps: float = 0.0,
) -> QualityProfile:
    """Aggregate QualityProfile across sampled video frames plus bitrate/bpp check."""
    if not frames:
        return QualityProfile(
            resolution=[0, 0],
            is_low_resolution=True,
            blur_score=0.0,
            compression_severity=CompressionSeverity.HEAVY,
            critical_quality_failure=True,
            notes=["No readable video frames decoded."],
        )

    profiles = [profile_image_quality(frame) for frame in frames[:8]]
    w, h = profiles[0].resolution
    avg_blur = float(np.mean([p.blur_score for p in profiles]))
    avg_lap = float(np.mean([p.laplacian_variance for p in profiles]))
    avg_block = float(np.mean([p.jpeg_blockiness for p in profiles]))
    is_graphic = sum(1 for p in profiles if p.is_screenshot_or_graphic) > len(profiles) // 2

    # Estimate bits per pixel per frame for video compression severity
    severity_signal = avg_block
    if file_size_bytes and duration_sec > 0 and fps > 0 and w > 0 and h > 0:
        total_frames = max(1.0, duration_sec * fps)
        bpp = (file_size_bytes * 8.0) / (total_frames * w * h)
        if bpp < 0.04:
            severity_signal = max(severity_signal, 0.78)
        elif bpp < 0.10:
            severity_signal = max(severity_signal, 0.45)

    if severity_signal >= 0.62:
        severity = CompressionSeverity.HEAVY
    elif severity_signal >= 0.32:
        severity = CompressionSeverity.MODERATE
    elif severity_signal >= 0.12:
        severity = CompressionSeverity.LOW
    else:
        severity = CompressionSeverity.NONE

    is_low_res = min(w, h) < 256
    critical_failure = min(w, h) < 64 or (min(w, h) < 128 and avg_blur < 0.12)

    notes: list[str] = []
    if is_low_res:
        notes.append(f"Low resolution video ({w}x{h} < 256px).")
    if severity in {CompressionSeverity.MODERATE, CompressionSeverity.HEAVY}:
        notes.append(f"{severity.value.capitalize()} video re-encoding / bitrate compression detected.")

    return QualityProfile(
        resolution=[w, h],
        is_low_resolution=is_low_res,
        blur_score=round(avg_blur, 4),
        laplacian_variance=round(avg_lap, 2),
        jpeg_blockiness=round(avg_block, 4),
        compression_severity=severity,
        is_screenshot_or_graphic=is_graphic,
        critical_quality_failure=critical_failure,
        notes=notes,
    )
