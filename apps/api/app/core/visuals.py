"""Visual explainability artifact generation (heatmap, ELA, 2D FFT, thumbnail)."""

from __future__ import annotations

from pathlib import Path
from typing import Sequence

import cv2
import numpy as np
from PIL import Image

from app.models.trufor_pixel import compute_2d_fft_spectrum, compute_ela_map
from app.schemas.forensic import HeatmapArtifact, VisualArtifacts


def generate_visual_artifacts(
    *,
    job_id: str,
    image: Image.Image,
    artifacts_dir: Path,
    heatmaps: Sequence[HeatmapArtifact] = (),
    save_original: bool = True,
    original_ext: str = ".png",
) -> VisualArtifacts:
    """Render and persist original, thumbnail, fused manipulation heatmap, ELA, and 2D FFT PNGs."""
    job_dir = artifacts_dir / job_id
    job_dir.mkdir(parents=True, exist_ok=True)

    rgb = image.convert("RGB")
    w, h = rgb.size
    # Cap visualization overlay resolution for fast UI rendering & bounded memory
    max_vis_dim = 1024
    if max(w, h) > max_vis_dim:
        scale = max_vis_dim / float(max(w, h))
        vis_size = (max(64, int(round(w * scale))), max(64, int(round(h * scale))))
        vis_img = rgb.resize(vis_size, Image.Resampling.LANCZOS)
    else:
        vis_size = (w, h)
        vis_img = rgb

    original_url: str | None = None
    if save_original:
        ext = original_ext if original_ext.startswith(".") else f".{original_ext}"
        if ext.lower() not in {".png", ".jpg", ".jpeg", ".webp"}:
            ext = ".png"
        orig_path = job_dir / f"original{ext}"
        vis_img.save(orig_path)
        original_url = f"/artifacts/{job_id}/original{ext}"

    # Thumbnail
    thumb = vis_img.copy()
    thumb.thumbnail((360, 360), Image.Resampling.LANCZOS)
    thumb.save(job_dir / "thumbnail.png", format="PNG")

    # ELA image (colorized high-contrast error level map)
    ela_norm = compute_ela_map(vis_img, quality=90)
    ela_u8 = np.clip(ela_norm * 255.0, 0, 255).astype(np.uint8)
    ela_bgr = cv2.applyColorMap(ela_u8, cv2.COLORMAP_INFERNO)
    cv2.imwrite(str(job_dir / "ela.png"), ela_bgr)

    # 2D FFT spectrum
    fft_norm, _ = compute_2d_fft_spectrum(vis_img, target_size=(256, 256))
    fft_u8 = np.clip(fft_norm * 255.0, 0, 255).astype(np.uint8)
    fft_bgr = cv2.applyColorMap(fft_u8, cv2.COLORMAP_VIRIDIS)
    cv2.imwrite(str(job_dir / "fft.png"), fft_bgr)

    # Fused manipulation heatmap overlay (blended onto RGB + RGBA standalone heatmap)
    fused_heat: np.ndarray | None = None
    valid_maps: list[np.ndarray] = []
    for artifact in heatmaps:
        if artifact.heatmap is None:
            continue
        arr = np.asarray(artifact.heatmap, dtype=np.float32)
        if arr.ndim != 2 or arr.size == 0:
            continue
        resized = cv2.resize(arr, vis_size, interpolation=cv2.INTER_CUBIC)
        valid_maps.append(np.clip(resized, 0.0, 1.0))

    if valid_maps:
        fused_heat = np.mean(valid_maps, axis=0)
    else:
        fused_heat = cv2.resize(ela_norm, vis_size, interpolation=cv2.INTER_CUBIC)

    heat_u8 = np.clip(fused_heat * 255.0, 0, 255).astype(np.uint8)
    heat_color_bgr = cv2.applyColorMap(heat_u8, cv2.COLORMAP_TURBO)
    orig_bgr = cv2.cvtColor(np.asarray(vis_img), cv2.COLOR_RGB2BGR)
    blended_bgr = cv2.addWeighted(orig_bgr, 0.45, heat_color_bgr, 0.55, 0)
    cv2.imwrite(str(job_dir / "heatmap.png"), blended_bgr)

    return VisualArtifacts(
        original_url=original_url,
        thumbnail_url=f"/artifacts/{job_id}/thumbnail.png",
        heatmap_url=f"/artifacts/{job_id}/heatmap.png",
        ela_url=f"/artifacts/{job_id}/ela.png",
        fft_url=f"/artifacts/{job_id}/fft.png",
    )
