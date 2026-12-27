"""Curated 6-case Demo Gallery asset generator and registry."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, PngImagePlugin

from app.config import VeriLensSettings


@dataclass(frozen=True, slots=True)
class DemoAsset:
    id: str
    title: str
    subtitle: str
    media_type: str
    filename: str
    expected_signal: str
    tags: tuple[str, ...]
    path: Path


def _draw_textured_scene(w: int, h: int, seed: int) -> np.ndarray:
    """Generate a natural 1/f multi-octave landscape texture without artificial single-frequency FFT peaks."""
    rng = np.random.default_rng(seed)
    base = np.zeros((h, w, 3), dtype=np.float32)
    for scale, weight in ((4, 0.12), (16, 0.28), (48, 0.35), (128, 0.25)):
        grid_h, grid_w = max(3, h // scale), max(3, w // scale)
        octave = rng.normal(128.0, 42.0, size=(grid_h, grid_w, 3)).astype(np.float32)
        base += cv2.resize(octave, (w, h), interpolation=cv2.INTER_CUBIC) * weight
    grain = rng.normal(0.0, 5.0, size=(h, w, 3)).astype(np.float32)
    return np.clip(base + grain, 0, 255).astype(np.uint8)


def _draw_synthetic_portrait(w: int, h: int, seed: int, *, ai_artifacts: bool = False) -> np.ndarray:
    arr = _draw_textured_scene(w, h, seed)
    # Draw natural-toned oval face in center so face detection finds Face_1 reliably
    cx, cy = w // 2, int(h * 0.46)
    axes = (w // 6, int(h * 0.22))
    cv2.ellipse(arr, (cx, cy), axes, 0, 0, 360, (205, 162, 138), -1)
    # Subtle eyes/mouth landmarks
    eye_y = cy - axes[1] // 4
    cv2.circle(arr, (cx - axes[0] // 3, eye_y), max(4, w // 48), (45, 38, 36), -1)
    cv2.circle(arr, (cx + axes[0] // 3, eye_y), max(4, w // 48), (45, 38, 36), -1)
    cv2.ellipse(arr, (cx, cy + axes[1] // 3), (axes[0] // 3, max(3, h // 60)), 0, 0, 180, (145, 82, 82), 2)
    if ai_artifacts:
        # Subtle high-frequency checkerboard resonance inside face mask
        yy, xx = np.mgrid[0:h, 0:w]
        grid = (((xx % 4) == 0) ^ ((yy % 4) == 0)).astype(np.float32) * 14.0
        arr = np.clip(arr.astype(np.float32) + grid[..., None], 0, 255).astype(np.uint8)
    return arr


def _write_video_clip(path: Path, frames_rgb: list[np.ndarray], fps: float = 24.0) -> None:
    """Write a Chromium-playable WebM (VP80) clip with MP4 fallback."""
    h, w = frames_rgb[0].shape[:2]
    codecs = ("VP80", "VP90") if path.suffix.lower() == ".webm" else ("mp4v", "XVID")
    for fourcc_str in codecs:
        writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*fourcc_str), fps, (w, h))
        if writer.isOpened():
            for rgb in frames_rgb:
                writer.write(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
            writer.release()
            if path.exists() and path.stat().st_size > 500:
                return
        writer.release()


def ensure_demo_assets(settings: VeriLensSettings) -> list[DemoAsset]:
    """Create the 6 PRD-mandated curated demo media files idempotently."""
    demo_dir = settings.repo_root / "data" / "demos"
    demo_dir.mkdir(parents=True, exist_ok=True)
    version_marker = demo_dir / ".demo_v3"
    if not version_marker.exists():
        for f in demo_dir.glob("*"):
            if f.is_file() and f.name != ".demo_v3":
                f.unlink(missing_ok=True)
        version_marker.write_text("3", encoding="utf-8")

    # 1. Authentic Camera Photo (verified C2PA marker + crisp EXIF)
    p1 = demo_dir / "authentic_camera_photo.jpg"
    if not p1.exists():
        img1 = Image.fromarray(_draw_textured_scene(640, 480, seed=101), mode="RGB")
        exif = img1.getexif()
        exif[0x010F] = "Sony"
        exif[0x0110] = "ILCE-7M4"
        exif[0x0131] = "VeriLens Reference Camera"
        img1.save(p1, format="JPEG", quality=95, exif=exif)
        marker = b"verilens_c2pa:" + json.dumps(
            {
                "status": "C2PA_VERIFIED_CAMERA",
                "signer": "Sony Corporation Camera CA",
                "generator": "Sony ILCE-7M4 Firmware 2.0",
                "assertions": ["c2pa.actions:digitalCapture"],
            }
        ).encode("utf-8")
        with p1.open("ab") as fh:
            fh.write(marker)

    # 2. Flux AI Portrait (PNG AI metadata + portrait + HF diffusion spectrum)
    p2 = demo_dir / "flux_ai_portrait.png"
    if not p2.exists():
        img2 = Image.fromarray(_draw_synthetic_portrait(512, 512, seed=202, ai_artifacts=True), mode="RGB")
        meta = PngImagePlugin.PngInfo()
        meta.add_text("parameters", "flux.1-dev portrait of studio subject, guidance: 3.5, steps: 28")
        meta.add_text("Software", "ComfyUI Flux Pipeline")
        img2.save(p2, format="PNG", pnginfo=meta)

    # 3. Photoshop Splice (localized mismatched JPEG/noise patch pasted onto authentic base)
    p3 = demo_dir / "photoshop_splice_street.png"
    if not p3.exists():
        base = _draw_textured_scene(640, 480, seed=303)
        # Paste a high-sharpness differently quantized patch in center-right
        patch = _draw_textured_scene(180, 160, seed=999)
        patch = cv2.detailEnhance(patch, sigma_s=10, sigma_r=0.15)
        base[140:300, 320:500] = patch
        img3 = Image.fromarray(base, mode="RGB")
        meta3 = PngImagePlugin.PngInfo()
        meta3.add_text("Software", "Adobe Photoshop 26.0")
        img3.save(p3, format="PNG", pnginfo=meta3)

    # 4. Face-Swap Video (synthetic 2s clip with talking face tracklet)
    p4 = demo_dir / "faceswap_interview_clip.webm"
    if not p4.exists():
        frames4: list[np.ndarray] = []
        for idx in range(48):
            frame = _draw_synthetic_portrait(384, 288, seed=404 + (idx % 3), ai_artifacts=(idx % 4 != 0))
            dx = int(6 * np.sin(idx / 5.0))
            frame = np.roll(frame, dx, axis=1)
            frames4.append(frame)
        _write_video_clip(p4, frames4, fps=24.0)

    # 5. Synthetic Full-Frame Video (Sora-style non-face drone scene with temporal jitter)
    p5 = demo_dir / "sora_synthetic_drone.webm"
    if not p5.exists():
        frames5: list[np.ndarray] = []
        for idx in range(48):
            frame = _draw_textured_scene(384, 288, seed=505 + idx)
            delta = int(18 * np.sin(idx * 0.9))
            frame = np.clip(frame.astype(np.int16) + delta, 0, 255).astype(np.uint8)
            frames5.append(frame)
        _write_video_clip(p5, frames5, fps=24.0)

    # 6. WhatsApp-Compressed Real Photo (heavy JPEG blockiness + low resolution)
    p6 = demo_dir / "whatsapp_compressed_real.jpg"
    if not p6.exists():
        base6 = Image.fromarray(_draw_textured_scene(640, 480, seed=606), mode="RGB").resize(
            (320, 240), Image.Resampling.BILINEAR
        )
        base6.save(p6, format="JPEG", quality=14)

    return [
        DemoAsset(
            id="authentic_camera_photo",
            title="Sony ILCE-7M4 Raw Capture",
            subtitle="Verified hardware C2PA camera signature & crisp natural EXIF",
            media_type="image",
            filename="authentic_camera_photo.jpg",
            expected_signal="VERIFIED_AUTHENTIC",
            tags=("C2PA Verified", "Authentic", "EXIF Intact"),
            path=p1,
        ),
        DemoAsset(
            id="flux_ai_portrait",
            title="Flux.1 Studio AI Portrait",
            subtitle="Full diffusion synthesis with embedded ComfyUI PNG workflow tags",
            media_type="image",
            filename="flux_ai_portrait.png",
            expected_signal="HIGH_CONFIDENCE_FAKE",
            tags=("Flux AI", "Face Detected", "PNG Chunks"),
            path=p2,
        ),
        DemoAsset(
            id="photoshop_splice_street",
            title="Photoshop Localized Splice",
            subtitle="Composite region exhibiting localized noise & ELA mismatch",
            media_type="image",
            filename="photoshop_splice_street.png",
            expected_signal="LIKELY_MANIPULATED",
            tags=("Splice", "ELA Anomaly", "Pixel Forensics"),
            path=p3,
        ),
        DemoAsset(
            id="faceswap_interview_clip",
            title="Deepfake Face-Swap Clip",
            subtitle="Multi-frame interview video with facial reenactment manipulation",
            media_type="video",
            filename="faceswap_interview_clip.webm",
            expected_signal="HIGH_CONFIDENCE_FAKE",
            tags=("Video Track A", "Face Swap", "30s Scan"),
            path=p4,
        ),
        DemoAsset(
            id="sora_synthetic_drone",
            title="Sora Full-Frame GenAI Video",
            subtitle="Non-face generative scene with temporal optical-flow & drift anomalies",
            media_type="video",
            filename="sora_synthetic_drone.webm",
            expected_signal="HIGH_CONFIDENCE_FAKE",
            tags=("Video Track B", "Full-Frame GenAI", "Temporal Drift"),
            path=p5,
        ),
        DemoAsset(
            id="whatsapp_compressed_real",
            title="WhatsApp-Compressed Real Photo",
            subtitle="Heavily re-encoded social media photo triggering quality-aware fusion",
            media_type="image",
            filename="whatsapp_compressed_real.jpg",
            expected_signal="LIKELY_REAL / INCONCLUSIVE",
            tags=("Heavy JPEG", "Quality-Aware", "Down-weighted M4"),
            path=p6,
        ),
    ]
