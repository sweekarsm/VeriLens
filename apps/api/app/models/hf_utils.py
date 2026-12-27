"""Shared inference utilities, timeout wrapper, saliency generation, and HuggingFace/ONNX loaders."""

from __future__ import annotations

import logging
import os
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeoutError
from pathlib import Path
from typing import Any, Callable, TypeVar

import cv2
import numpy as np
from PIL import Image

from app.schemas.forensic import ComputeProfile

logger = logging.getLogger(__name__)
T = TypeVar("T")

_EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="verilens-detector")


def run_with_timeout(fn: Callable[[], T], timeout_sec: float) -> T:
    """Execute a synchronous detector call with a strict timeout guard."""
    future = _EXECUTOR.submit(fn)
    try:
        return future.result(timeout=timeout_sec)
    except FuturesTimeoutError as exc:
        future.cancel()
        raise TimeoutError(f"Detector exceeded {timeout_sec:.1f}s timeout") from exc


def auto_download_enabled() -> bool:
    return os.getenv("VERILENS_AUTO_DOWNLOAD", "0").strip().lower() in {"1", "true", "yes"}


def strict_weights_enabled() -> bool:
    return os.getenv("VERILENS_STRICT_WEIGHTS", "0").strip().lower() in {"1", "true", "yes"}


def try_load_hf_classifier(repo_id: str, profile: ComputeProfile) -> tuple[Any, Any, str] | None:
    """Attempt to load a cached HuggingFace image classifier (and optionally download if enabled)."""
    local_only = not auto_download_enabled()
    try:
        import torch
        from transformers import AutoImageProcessor, AutoModelForImageClassification

        processor = AutoImageProcessor.from_pretrained(repo_id, local_files_only=local_only)
        dtype = torch.float16 if (profile == ComputeProfile.STANDARD and torch.cuda.is_available()) else torch.float32
        model = AutoModelForImageClassification.from_pretrained(
            repo_id,
            local_files_only=local_only,
            torch_dtype=dtype,
        )
        device = "cuda" if (profile == ComputeProfile.STANDARD and torch.cuda.is_available()) else "cpu"
        model.to(device)
        model.eval()
        return processor, model, device
    except Exception as exc:
        logger.debug("HF model %s not loaded (local_only=%s): %s", repo_id, local_only, exc)
        return None


def try_load_onnx_session(repo_id: str, cache_dir: Path | None = None) -> tuple[Any, str] | None:
    """Attempt to load a local ONNX Runtime session if an .onnx model exists for the repo."""
    try:
        import onnxruntime as ort
        from huggingface_hub import snapshot_download

        local_only = not auto_download_enabled()
        local_dir = Path(
            snapshot_download(
                repo_id=repo_id,
                allow_patterns=["*.onnx", "*.json"],
                local_files_only=local_only,
                cache_dir=str(cache_dir) if cache_dir else None,
            )
        )
        onnx_files = sorted(local_dir.glob("*.onnx"))
        if not onnx_files:
            return None
        providers = ["CPUExecutionProvider"]
        session = ort.InferenceSession(str(onnx_files[0]), providers=providers)
        return session, session.get_inputs()[0].name
    except Exception as exc:
        logger.debug("ONNX session for %s unavailable: %s", repo_id, exc)
        return None


def infer_hf_fake_probability(
    processor: Any,
    model: Any,
    device: str,
    image: Image.Image,
) -> float:
    """Run forward pass on a HuggingFace image classifier and extract fake class probability."""
    import torch

    inputs = processor(images=image.convert("RGB"), return_tensors="pt")
    inputs = {k: v.to(device) for k, v in inputs.items()}
    with torch.no_grad():
        outputs = model(**inputs)
        logits = outputs.logits
        if logits.shape[-1] == 1:
            return float(torch.sigmoid(logits[0, 0]).item())
        probs = torch.softmax(logits.float(), dim=-1)[0]
        id2label = getattr(model.config, "id2label", {}) or {}
        fake_idx = None
        for idx, lbl in id2label.items():
            name = str(lbl).lower()
            if any(tok in name for tok in ("fake", "ai", "synth", "deepfake", "generated", "manipulated")):
                fake_idx = int(idx)
                break
        if fake_idx is None:
            fake_idx = 1 if probs.shape[0] > 1 else 0
        return float(probs[fake_idx].item())


def compute_hf_input_gradient_heatmap(
    processor: Any,
    model: Any,
    device: str,
    image: Image.Image,
    target_size: tuple[int, int] = (128, 128),
) -> np.ndarray | None:
    """Compute smooth input-gradient saliency map for any ViT/SigLIP classifier."""
    try:
        import torch

        inputs = processor(images=image.convert("RGB"), return_tensors="pt")
        pixel_values = inputs["pixel_values"].to(device).float().detach().requires_grad_(True)
        model_inputs = {k: v.to(device) for k, v in inputs.items() if k != "pixel_values"}
        model_inputs["pixel_values"] = pixel_values

        outputs = model(**model_inputs)
        logits = outputs.logits
        if logits.shape[-1] == 1:
            target = logits[0, 0]
        else:
            id2label = getattr(model.config, "id2label", {}) or {}
            fake_idx = 1 if logits.shape[-1] > 1 else 0
            for idx, lbl in id2label.items():
                if any(tok in str(lbl).lower() for tok in ("fake", "ai", "synth", "deepfake")):
                    fake_idx = int(idx)
                    break
            target = logits[0, fake_idx]

        model.zero_grad(set_to_none=True)
        target.backward()
        grad = pixel_values.grad.detach().abs().max(dim=1)[0][0].cpu().numpy()
        grad = cv2.GaussianBlur(grad.astype(np.float32), (9, 9), 0)
        gmin, gmax = float(grad.min()), float(grad.max())
        if gmax - gmin > 1e-8:
            grad = (grad - gmin) / (gmax - gmin)
        resized = cv2.resize(grad, target_size, interpolation=cv2.INTER_CUBIC)
        return np.clip(resized, 0.0, 1.0).astype(np.float32)
    except Exception:
        return None


def compute_spectral_semantic_features(image: Image.Image) -> dict[str, float]:
    """Extract fast CPU signal-forensic statistics used by lite local fallback models."""
    rgb = np.asarray(image.convert("RGB").resize((256, 256), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    # High-frequency residual & kurtosis
    lap = cv2.Laplacian(gray, cv2.CV_32F)
    lap_std = float(np.std(lap))
    lap_abs_mean = float(np.mean(np.abs(lap)))

    # 2D FFT high-frequency ratio + azimuthal periodicity peak
    fshift = np.fft.fftshift(np.fft.fft2(gray))
    mag = np.log1p(np.abs(fshift))
    h, w = mag.shape
    cy, cx = h // 2, w // 2
    yy, xx = np.ogrid[:h, :w]
    dist = np.sqrt((yy - cy) ** 2 + (xx - cx) ** 2)
    hf_mask = dist > (0.35 * min(h, w))
    lf_mask = (dist > 2) & (dist <= 0.15 * min(h, w))
    hf_ratio = float(mag[hf_mask].mean() / max(mag[lf_mask].mean(), 1e-4))
    hf_peak_z = float((mag[hf_mask].max() - mag[hf_mask].mean()) / max(mag[hf_mask].std(), 1e-4))

    # RGB channel noise residual cross-correlation (natural sensors correlate less sharply than diffusion decoders)
    res_r = rgb[:, :, 0] - cv2.GaussianBlur(rgb[:, :, 0], (3, 3), 0)
    res_g = rgb[:, :, 1] - cv2.GaussianBlur(rgb[:, :, 1], (3, 3), 0)
    corr_rg = float(np.corrcoef(res_r.ravel(), res_g.ravel())[0, 1]) if np.std(res_r) > 1e-5 else 0.0
    if np.isnan(corr_rg):
        corr_rg = 0.0

    # Patch variance spread (splices exhibit high local noise std heterogeneity)
    patches = lap.reshape(8, 32, 8, 32).transpose(0, 2, 1, 3).reshape(64, -1)
    patch_stds = np.std(patches, axis=1)
    patch_cv = float(np.std(patch_stds) / max(float(np.mean(patch_stds)), 1e-5))

    return {
        "lap_std": lap_std,
        "lap_abs_mean": lap_abs_mean,
        "hf_ratio": hf_ratio,
        "hf_peak_z": hf_peak_z,
        "corr_rg": corr_rg,
        "patch_cv": patch_cv,
    }


def make_tta_variants(image: Image.Image) -> list[Image.Image]:
    """Generate horizontal-flip and 95% center-crop TTA views."""
    w, h = image.size
    flipped = image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    dx = max(1, int(w * 0.025))
    dy = max(1, int(h * 0.025))
    cropped = image.crop((dx, dy, max(dx + 8, w - dx), max(dy + 8, h - dy))).resize((w, h), Image.Resampling.BICUBIC)
    return [image, flipped, cropped]
