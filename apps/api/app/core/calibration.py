"""Layer 3: Per-model probability calibration (temperature scaling, isotonic, and metrics)."""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Sequence

import numpy as np
from scipy.optimize import minimize_scalar
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import brier_score_loss, roc_auc_score, roc_curve


EPS = 1e-6


def clip_prob(p: float, eps: float = EPS) -> float:
    return float(min(max(float(p), eps), 1.0 - eps))


def prob_to_logit(p: float, eps: float = EPS) -> float:
    p_c = clip_prob(p, eps=eps)
    return math.log(p_c / (1.0 - p_c))


def sigmoid(z: float) -> float:
    if z >= 0:
        ez = math.exp(-min(z, 60.0))
        return 1.0 / (1.0 + ez)
    ez = math.exp(max(z, -60.0))
    return ez / (1.0 + ez)


@dataclass(slots=True)
class ModelCalibrationParams:
    method: str = "temperature"  # temperature | isotonic
    temperature: float = 1.0
    bias: float = 0.0
    isotonic_x: list[float] = field(default_factory=list)
    isotonic_y: list[float] = field(default_factory=list)
    metrics: dict[str, float] = field(default_factory=dict)

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> ModelCalibrationParams:
        if not data:
            return cls()
        return cls(
            method=str(data.get("method", "temperature")),
            temperature=float(data.get("temperature", 1.0)),
            bias=float(data.get("bias", 0.0)),
            isotonic_x=[float(x) for x in data.get("isotonic_x", [])],
            isotonic_y=[float(y) for y in data.get("isotonic_y", [])],
            metrics={k: float(v) for k, v in (data.get("metrics") or {}).items()},
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "method": self.method,
            "temperature": round(self.temperature, 6),
            "bias": round(self.bias, 6),
            "isotonic_x": [round(x, 6) for x in self.isotonic_x],
            "isotonic_y": [round(y, 6) for y in self.isotonic_y],
            "metrics": {k: round(v, 6) for k, v in self.metrics.items()},
        }


def calibrate_probability(
    raw_score: float,
    params: ModelCalibrationParams | dict[str, Any] | None = None,
) -> float:
    """Apply temperature scaling or piecewise isotonic calibration to a raw detector probability."""
    cfg = params if isinstance(params, ModelCalibrationParams) else ModelCalibrationParams.from_dict(params)
    p = clip_prob(raw_score)

    if cfg.method == "isotonic" and len(cfg.isotonic_x) >= 2 and len(cfg.isotonic_x) == len(cfg.isotonic_y):
        calibrated = float(np.interp(p, cfg.isotonic_x, cfg.isotonic_y))
        return round(clip_prob(calibrated, eps=1e-4), 4)

    temp = max(cfg.temperature, 0.05)
    calibrated = sigmoid((prob_to_logit(p) / temp) + cfg.bias)
    return round(clip_prob(calibrated, eps=1e-4), 4)


def compute_expected_calibration_error(
    probs: Sequence[float] | np.ndarray,
    labels: Sequence[int] | np.ndarray,
    *,
    n_bins: int = 15,
) -> float:
    """Compute Expected Calibration Error (ECE) over equal-width probability bins."""
    p_arr = np.asarray(probs, dtype=np.float64)
    y_arr = np.asarray(labels, dtype=np.float64)
    if len(p_arr) == 0:
        return 0.0

    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = float(len(p_arr))
    for i in range(n_bins):
        low, high = bins[i], bins[i + 1]
        if i == n_bins - 1:
            mask = (p_arr >= low) & (p_arr <= high)
        else:
            mask = (p_arr >= low) & (p_arr < high)
        count = int(mask.sum())
        if count == 0:
            continue
        acc = float(y_arr[mask].mean())
        conf = float(p_arr[mask].mean())
        ece += (count / n) * abs(acc - conf)
    return round(float(ece), 6)


def compute_brier_score(
    probs: Sequence[float] | np.ndarray,
    labels: Sequence[int] | np.ndarray,
) -> float:
    p_arr = np.asarray(probs, dtype=np.float64)
    y_arr = np.asarray(labels, dtype=np.int32)
    if len(p_arr) == 0:
        return 0.0
    return round(float(brier_score_loss(y_arr, p_arr)), 6)


def compute_auroc(
    probs: Sequence[float] | np.ndarray,
    labels: Sequence[int] | np.ndarray,
) -> float:
    p_arr = np.asarray(probs, dtype=np.float64)
    y_arr = np.asarray(labels, dtype=np.int32)
    if len(np.unique(y_arr)) < 2:
        return 0.5
    return round(float(roc_auc_score(y_arr, p_arr)), 6)


def compute_fpr_at_tpr(
    probs: Sequence[float] | np.ndarray,
    labels: Sequence[int] | np.ndarray,
    *,
    target_tpr: float = 0.95,
) -> float:
    """Compute False Positive Rate at a target True Positive Rate (default 95% TPR)."""
    p_arr = np.asarray(probs, dtype=np.float64)
    y_arr = np.asarray(labels, dtype=np.int32)
    if len(np.unique(y_arr)) < 2:
        return 1.0
    fpr, tpr, _ = roc_curve(y_arr, p_arr)
    idx = np.where(tpr >= target_tpr)[0]
    if len(idx) == 0:
        return 1.0
    return round(float(fpr[idx[0]]), 6)


def compute_calibration_metrics(
    probs: Sequence[float] | np.ndarray,
    labels: Sequence[int] | np.ndarray,
) -> dict[str, float]:
    """Compute ECE, Brier Score, AUROC, and FPR @ 95% TPR."""
    return {
        "ece": compute_expected_calibration_error(probs, labels),
        "brier_score": compute_brier_score(probs, labels),
        "auroc": compute_auroc(probs, labels),
        "fpr_at_95_tpr": compute_fpr_at_tpr(probs, labels, target_tpr=0.95),
    }


def fit_temperature_scalar(
    raw_probs: Sequence[float] | np.ndarray,
    labels: Sequence[int] | np.ndarray,
) -> float:
    """Fit optimal temperature scalar T minimizing binary negative log-likelihood."""
    p_arr = np.clip(np.asarray(raw_probs, dtype=np.float64), EPS, 1.0 - EPS)
    y_arr = np.asarray(labels, dtype=np.float64)
    logits = np.log(p_arr / (1.0 - p_arr))

    def _nll(temp: float) -> float:
        scaled = logits / max(temp, 0.05)
        # Numerically stable softplus BCE
        loss = np.maximum(scaled, 0.0) - scaled * y_arr + np.log1p(np.exp(-np.abs(scaled)))
        return float(np.mean(loss))

    res = minimize_scalar(_nll, bounds=(0.15, 8.0), method="bounded")
    return round(float(res.x), 6)


def fit_isotonic_mapping(
    raw_probs: Sequence[float] | np.ndarray,
    labels: Sequence[int] | np.ndarray,
) -> tuple[list[float], list[float]]:
    """Fit piecewise monotonic isotonic calibration curve."""
    p_arr = np.clip(np.asarray(raw_probs, dtype=np.float64), EPS, 1.0 - EPS)
    y_arr = np.asarray(labels, dtype=np.float64)
    iso = IsotonicRegression(y_min=0.001, y_max=0.999, out_of_bounds="clip")
    iso.fit(p_arr, y_arr)
    xs = [float(x) for x in iso.X_thresholds_]
    ys = [float(y) for y in iso.y_thresholds_]
    return xs, ys


def fit_model_calibration(
    raw_probs: Sequence[float] | np.ndarray,
    labels: Sequence[int] | np.ndarray,
    *,
    method: str = "temperature",
) -> tuple[ModelCalibrationParams, dict[str, float], dict[str, float]]:
    """Fit calibration parameters and return (params, raw_metrics, calibrated_metrics)."""
    raw_metrics = compute_calibration_metrics(raw_probs, labels)
    if method == "isotonic":
        xs, ys = fit_isotonic_mapping(raw_probs, labels)
        params = ModelCalibrationParams(
            method="isotonic",
            temperature=1.0,
            isotonic_x=xs,
            isotonic_y=ys,
        )
    else:
        temp = fit_temperature_scalar(raw_probs, labels)
        params = ModelCalibrationParams(method="temperature", temperature=temp)

    cal_probs = [calibrate_probability(float(p), params) for p in raw_probs]
    cal_metrics = compute_calibration_metrics(cal_probs, labels)
    params.metrics = cal_metrics
    return params, raw_metrics, cal_metrics


def load_calibration_config(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def save_calibration_config(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2)
        fh.write("\n")
