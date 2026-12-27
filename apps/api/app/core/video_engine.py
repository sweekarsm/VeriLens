"""Layer 2: Spatio-Temporal Video Forensic Engine (PySceneDetect, Track A Multi-Face, Track B Temporal Coherence)."""

from __future__ import annotations

import gc
import math
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image

from app.config import VeriLensSettings
from app.core.faces import crop_aligned_face, detect_faces
from app.core.quality import profile_video_quality
from app.core.visuals import generate_visual_artifacts
from app.models.base import ModelRegistry
from app.schemas.forensic import (
    AnalysisMode,
    ComputeProfile,
    DetectorOutput,
    FaceBox,
    FaceTrack,
    FrameTelemetry,
    HeatmapArtifact,
    ProvenanceInfo,
    QualityProfile,
    VideoTelemetry,
    VisualArtifacts,
)


@dataclass(slots=True)
class VideoPipelineResult:
    quality: QualityProfile
    outputs: list[DetectorOutput]
    telemetry: VideoTelemetry
    visual_artifacts: VisualArtifacts


def _bbox_iou(a: list[int], b: list[int]) -> float:
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    x0 = max(ax, bx)
    y0 = max(ay, by)
    x1 = min(ax + aw, bx + bw)
    y1 = min(ay + ah, by + bh)
    if x1 <= x0 or y1 <= y0:
        return 0.0
    inter = float((x1 - x0) * (y1 - y0))
    union = float(aw * ah + bw * bh - inter)
    return inter / max(union, 1.0)


def _crop_color_embedding(crop: Image.Image) -> np.ndarray:
    """Fast compact normalized HSV+spatial descriptor for tracklet identity association."""
    arr = np.asarray(crop.convert("RGB").resize((24, 24)), dtype=np.float32) / 255.0
    hsv = cv2.cvtColor((arr * 255).astype(np.uint8), cv2.COLOR_RGB2HSV)
    hist = cv2.calcHist([hsv], [0, 1], None, [12, 8], [0, 180, 0, 256]).flatten().astype(np.float32)
    spatial = cv2.resize(arr, (8, 8)).flatten().astype(np.float32)
    vec = np.concatenate([hist / max(float(np.linalg.norm(hist)), 1e-6), spatial / max(float(np.linalg.norm(spatial)), 1e-6)])
    norm = float(np.linalg.norm(vec))
    return vec / max(norm, 1e-6)


def _detect_shot_boundaries(file_path: Path, total_frames: int) -> list[tuple[int, int]]:
    """Detect shot boundaries via PySceneDetect ContentDetector with single-shot fallback."""
    if total_frames <= 4:
        return [(0, max(1, total_frames))]
    try:
        from scenedetect import SceneManager, open_video
        from scenedetect.detectors import ContentDetector

        video = open_video(str(file_path))
        scene_manager = SceneManager()
        scene_manager.add_detector(ContentDetector(threshold=27.0))
        scene_manager.detect_scenes(video, show_progress=False)
        scene_list = scene_manager.get_scene_list()
        if scene_list:
            out: list[tuple[int, int]] = []
            for s in scene_list:
                f0 = int(s[0].frame_num if hasattr(s[0], "frame_num") else s[0].get_frames())
                f1 = int(s[1].frame_num if hasattr(s[1], "frame_num") else s[1].get_frames())
                out.append((f0, max(f0 + 1, f1)))
            return out
    except Exception:
        pass
    return [(0, total_frames)]


def extract_stratified_frames(
    file_path: Path,
    *,
    target_frames: int = 16,
) -> tuple[list[tuple[int, float, Image.Image]], float, float]:
    """Extract stratified frames across shots + high-motion peaks without holding full video in RAM."""
    cap = cv2.VideoCapture(str(file_path))
    if not cap.isOpened():
        raise ValueError(f"Unable to open video stream: {file_path}")

    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 24.0)
        if fps <= 0 or math.isnan(fps):
            fps = 24.0
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        if total_frames <= 0:
            # Count sequentially on streams lacking frame count metadata
            decoded: list[tuple[int, float, Image.Image]] = []
            idx = 0
            while True:
                ok, bgr = cap.read()
                if not ok:
                    break
                if idx % 2 == 0 and len(decoded) < target_frames:
                    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
                    decoded.append((idx, round(idx / fps, 3), Image.fromarray(rgb)))
                idx += 1
            duration_sec = round(idx / fps, 3) if idx > 0 else 0.0
            return decoded, fps, duration_sec

        duration_sec = round(total_frames / fps, 3)
        shots = _detect_shot_boundaries(file_path, total_frames)

        # Allocate stratified indices uniformly across detected shots
        chosen_indices: set[int] = set()
        total_shot_len = sum(max(1, e - s) for s, e in shots)
        for start, end in shots:
            span = max(1, end - start)
            quota = max(2, int(round(target_frames * (span / max(1, total_shot_len)))))
            for pos in np.linspace(start, max(start, end - 1), num=min(quota, span)):
                chosen_indices.add(int(round(pos)))

        # Add high-motion candidates by lightweight subsampled luma delta scan
        probe_step = max(1, total_frames // min(total_frames, 48))
        motion_scores: list[tuple[float, int]] = []
        prev_small: np.ndarray | None = None
        for idx in range(0, total_frames, probe_step):
            cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
            ok, bgr = cap.read()
            if not ok:
                continue
            small = cv2.resize(cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY), (64, 36))
            if prev_small is not None:
                diff = float(np.mean(np.abs(small.astype(np.float32) - prev_small.astype(np.float32))))
                motion_scores.append((diff, idx))
            prev_small = small

        motion_scores.sort(reverse=True)
        for _, m_idx in motion_scores[: max(2, target_frames // 4)]:
            if len(chosen_indices) < target_frames + 4:
                chosen_indices.add(m_idx)

        sorted_indices = sorted(chosen_indices)
        if len(sorted_indices) > target_frames:
            pick = np.linspace(0, len(sorted_indices) - 1, num=target_frames)
            sorted_indices = [sorted_indices[int(round(i))] for i in pick]

        frames: list[tuple[int, float, Image.Image]] = []
        for idx in sorted_indices:
            cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
            ok, bgr = cap.read()
            if not ok:
                continue
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            frames.append((int(idx), round(idx / fps, 3), Image.fromarray(rgb)))

        return frames, round(fps, 2), duration_sec
    finally:
        cap.release()


def compute_temporal_coherence(
    frames: list[tuple[int, float, Image.Image]],
    per_frame_faces: list[list[FaceBox]],
) -> tuple[float, list[float], list[float]]:
    """Measure optical-flow jitter residuals, embedding drift, and background flicker."""
    n = len(frames)
    if n <= 1:
        return 1.0, [0.0] * n, [0.0] * n

    flow_jitters: list[float] = [0.0]
    emb_drifts: list[float] = [0.0]
    bg_flickers: list[float] = []

    prev_gray: np.ndarray | None = None
    prev_flow: np.ndarray | None = None
    prev_emb: np.ndarray | None = None

    for idx, (_, _, img) in enumerate(frames):
        rgb_small = np.asarray(img.convert("RGB").resize((160, 120), Image.Resampling.BILINEAR), dtype=np.uint8)
        gray = cv2.cvtColor(rgb_small, cv2.COLOR_RGB2GRAY)

        # Compact spectral+spatial frame descriptor representing CLS embedding drift
        f32 = gray.astype(np.float32) / 255.0
        dct_low = cv2.dct(cv2.resize(f32, (32, 32)))[:8, :8].flatten()
        emb = dct_low / max(float(np.linalg.norm(dct_low)), 1e-6)

        if prev_gray is not None and prev_emb is not None:
            drift = float(np.linalg.norm(emb - prev_emb))
            emb_drifts.append(round(drift, 4))

            flow = cv2.calcOpticalFlowFarneback(
                prev_gray,
                gray,
                None,
                pyr_scale=0.5,
                levels=2,
                winsize=9,
                iterations=2,
                poly_n=5,
                poly_sigma=1.1,
                flags=0,
            )
            if prev_flow is not None:
                accel = np.linalg.norm(flow - prev_flow, axis=-1)
                jitter = float(np.mean(accel))
            else:
                jitter = float(np.std(np.linalg.norm(flow, axis=-1))) * 0.4
            flow_jitters.append(round(jitter, 4))
            prev_flow = flow

            # Background flicker excluding face bboxes
            w_orig, h_orig = img.size
            mask = np.ones_like(gray, dtype=bool)
            for fb in per_frame_faces[idx]:
                x, y, bw, bh = fb.bbox
                sx0 = max(0, int(x * 160 / max(1, w_orig)))
                sy0 = max(0, int(y * 120 / max(1, h_orig)))
                sx1 = min(160, int((x + bw) * 160 / max(1, w_orig)))
                sy1 = min(120, int((y + bh) * 120 / max(1, h_orig)))
                mask[sy0:sy1, sx0:sx1] = False
            if mask.any():
                bg_diff = float(np.mean(np.abs(gray[mask].astype(np.float32) - prev_gray[mask].astype(np.float32))))
                bg_flickers.append(bg_diff / 255.0)

        prev_gray = gray
        prev_emb = emb

    mean_jitter = float(np.mean(flow_jitters[1:])) if len(flow_jitters) > 1 else 0.0
    mean_drift = float(np.mean(emb_drifts[1:])) if len(emb_drifts) > 1 else 0.0
    mean_flicker = float(np.mean(bg_flickers)) if bg_flickers else 0.0

    anomaly = min(1.0, 0.45 * min(1.0, mean_jitter / 3.5) + 0.35 * min(1.0, mean_drift / 0.6) + 0.20 * min(1.0, mean_flicker / 0.12))
    coherence_score = round(float(np.clip(1.0 - anomaly, 0.05, 0.99)), 4)
    return coherence_score, flow_jitters, emb_drifts


def top_k_peak_weighted_aggregation(frame_scores: list[float], *, top_fraction: float = 0.20) -> float:
    """70% weight on top-20% most suspicious contiguous temporal window + 30% global median."""
    if not frame_scores:
        return 0.5
    n = len(frame_scores)
    if n == 1:
        return round(float(frame_scores[0]), 4)

    win = max(2, int(math.ceil(n * top_fraction)))
    win = min(win, n)
    best_win_mean = max(float(np.mean(frame_scores[i : i + win])) for i in range(0, n - win + 1))
    global_med = float(np.median(frame_scores))
    agg = 0.70 * best_win_mean + 0.30 * global_med
    return round(float(np.clip(agg, 0.01, 0.99)), 4)


def analyze_video_file(
    *,
    job_id: str,
    file_path: Path,
    filename: str,
    registry: ModelRegistry,
    settings: VeriLensSettings,
    mode: AnalysisMode,
    enable_tta: bool,
    provenance: ProvenanceInfo,
) -> VideoPipelineResult:
    """Execute Dual-Track (Track A multi-face + Track B full-frame temporal) video forensics."""
    profile = ComputeProfile(settings.compute_profile)
    if profile == ComputeProfile.MOCK:
        target_frames = 12
    elif profile == ComputeProfile.LITE or mode == AnalysisMode.FAST:
        target_frames = 16
    else:
        target_frames = 32 if mode == AnalysisMode.DEEP else 16

    frames, fps, duration_sec = extract_stratified_frames(file_path, target_frames=target_frames)
    raw_imgs = [img for _, _, img in frames]
    file_size = file_path.stat().st_size if file_path.exists() else None
    quality = profile_video_quality(raw_imgs, file_size_bytes=file_size, duration_sec=duration_sec, fps=fps)

    # Track A Step 1: Detect faces & associate into persistent tracklets via IoU + embedding similarity
    per_frame_faces: list[list[FaceBox]] = []
    active_tracks: list[dict[str, Any]] = []  # {track_id, last_bbox, emb, crops, frame_indices, scores}

    for f_pos, (frame_idx, _, img) in enumerate(frames):
        detected = detect_faces(img)
        assigned: list[FaceBox] = []
        used_track_ids: set[str] = set()
        for det in detected:
            crop = crop_aligned_face(img, det.bbox, margin=1.3)
            emb = _crop_color_embedding(crop)

            best_idx = -1
            best_sim = -1.0
            for t_idx, tr in enumerate(active_tracks):
                if tr["track_id"] in used_track_ids:
                    continue
                iou = _bbox_iou(tr["last_bbox"], det.bbox)
                cos = float(np.dot(tr["emb"], emb))
                sim = 0.55 * iou + 0.45 * cos
                if (iou >= 0.20 or cos >= 0.72) and sim > best_sim:
                    best_sim = sim
                    best_idx = t_idx

            if best_idx >= 0:
                tr = active_tracks[best_idx]
                tr["last_bbox"] = det.bbox
                tr["emb"] = 0.7 * tr["emb"] + 0.3 * emb
                tr["emb"] /= max(float(np.linalg.norm(tr["emb"])), 1e-6)
                tr["crops"].append((f_pos, crop))
                track_id = tr["track_id"]
            else:
                track_id = f"Face_{len(active_tracks) + 1}"
                active_tracks.append(
                    {
                        "track_id": track_id,
                        "last_bbox": det.bbox,
                        "emb": emb,
                        "crops": [(f_pos, crop)],
                    }
                )
            used_track_ids.add(track_id)

            assigned.append(
                FaceBox(
                    track_id=track_id,
                    bbox=det.bbox,
                    fake_prob=0.5,
                    confidence=det.confidence,
                )
            )
        per_frame_faces.append(assigned)

    # Track B Step 1: Temporal Coherence Analyzer
    coherence_score, flow_jitters, emb_drifts = compute_temporal_coherence(frames, per_frame_faces)

    ctx_base: dict[str, Any] = {
        "filename_hint": filename,
        "c2pa_status": provenance.c2pa_status.value,
        "ai_metadata_tags": provenance.ai_metadata_tags,
    }

    # Score Track A (GenConViT + M3 SigLIP2 Face Specialist) across each tracklet
    genconvit_entry = registry.entries.get("genconvit_ed_vae")
    m3_entry = registry.entries.get("siglip_face")
    tracklet_crop_scores: dict[tuple[str, int], float] = {}
    face_tracks_summary: list[FaceTrack] = []
    genconvit_track_outputs: list[DetectorOutput] = []
    m3_frame_scores: list[float] = []

    art_job_dir = settings.artifacts_dir / job_id
    art_job_dir.mkdir(parents=True, exist_ok=True)

    for tr in active_tracks:
        track_id = tr["track_id"]
        crop_pairs: list[tuple[int, Image.Image]] = tr["crops"]
        crops_only = [c for _, c in crop_pairs]

        # Save representative face thumbnail for Multi-Face Identity Strip
        thumb_path = art_job_dir / f"face_{track_id}.png"
        face_thumb = crops_only[0].copy()
        face_thumb.thumbnail((160, 160), Image.Resampling.LANCZOS)
        face_thumb.save(thumb_path, format="PNG")
        thumb_url = f"/artifacts/{job_id}/face_{track_id}.png"

        per_crop_probs: list[float] = []
        if genconvit_entry and genconvit_entry.enabled and genconvit_entry.detector is not None:
            out_gc = genconvit_entry.detector.predict_tracklet(crops_only, quality, context=ctx_base)
            genconvit_track_outputs.append(out_gc)
            meta_scores = (out_gc.metadata or {}).get("frame_scores")
            if isinstance(meta_scores, list) and len(meta_scores) == len(crops_only):
                per_crop_probs = [float(s) for s in meta_scores]
            elif out_gc.raw_score is not None:
                per_crop_probs = [float(out_gc.raw_score)] * len(crops_only)

        # Blend M3 SigLIP2 Face Specialist onto tracklet crops when enabled
        if m3_entry and m3_entry.enabled and m3_entry.detector is not None:
            for idx_c, (f_pos, crop) in enumerate(crop_pairs):
                out_m3 = m3_entry.detector.predict(
                    crop,
                    quality,
                    enable_tta=False,
                    context={**ctx_base, "face_boxes": [FaceBox(track_id=track_id, bbox=[0, 0, crop.width, crop.height])]},
                )
                if out_m3.raw_score is not None:
                    m3_frame_scores.append(float(out_m3.raw_score))
                    if idx_c < len(per_crop_probs):
                        per_crop_probs[idx_c] = round(0.55 * per_crop_probs[idx_c] + 0.45 * float(out_m3.raw_score), 4)
                    else:
                        per_crop_probs.append(float(out_m3.raw_score))

        if not per_crop_probs:
            per_crop_probs = [0.5] * len(crops_only)

        for (f_pos, _), p in zip(crop_pairs, per_crop_probs):
            tracklet_crop_scores[(track_id, f_pos)] = round(float(p), 4)

        face_tracks_summary.append(
            FaceTrack(
                track_id=track_id,
                frames_present=len(crop_pairs),
                peak_fake_prob=round(float(max(per_crop_probs)), 4),
                mean_fake_prob=round(float(np.mean(per_crop_probs)), 4),
                thumbnail_url=thumb_url,
            )
        )

    # Track B Step 2: Run M1 and M2 on sampled full frames
    m1_entry = registry.entries.get("siglip_dinov2")
    m2_entry = registry.entries.get("community_vit")

    m1_scores: list[float] = []
    m2_scores: list[float] = []
    m1_lat = 0
    m2_lat = 0

    # Evaluate M1/M2 across up to 8 stratified keyframes in lite/fast or all frames in standard
    eval_positions = (
        list(range(len(frames)))
        if (profile == ComputeProfile.STANDARD and mode == AnalysisMode.DEEP)
        else sorted({int(round(i)) for i in np.linspace(0, max(0, len(frames) - 1), num=min(len(frames), 8))})
    )
    eval_set = set(eval_positions)

    frame_full_probs: list[float] = []
    for f_pos, (_, _, img) in enumerate(frames):
        s_list: list[float] = []
        if f_pos in eval_set or not frame_full_probs:
            if m1_entry and m1_entry.enabled and m1_entry.detector is not None:
                o1 = m1_entry.detector.predict(img, quality, enable_tta=False, context=ctx_base)
                m1_lat += o1.latency_ms
                if o1.raw_score is not None:
                    m1_scores.append(float(o1.raw_score))
                    s_list.append(float(o1.raw_score))
            if m2_entry and m2_entry.enabled and m2_entry.detector is not None:
                o2 = m2_entry.detector.predict(img, quality, enable_tta=False, context=ctx_base)
                m2_lat += o2.latency_ms
                if o2.raw_score is not None:
                    m2_scores.append(float(o2.raw_score))
                    s_list.append(float(o2.raw_score))
            base_prob = float(np.mean(s_list)) if s_list else 0.5
        else:
            base_prob = frame_full_probs[-1]

        # Blend temporal coherence anomaly modestly into per-frame synthetic score
        temporal_anom = 1.0 - coherence_score
        if flow_jitters[f_pos] > 1.8 or emb_drifts[f_pos] > 0.35:
            temporal_anom = max(temporal_anom, 0.72)
        combined_full = float(np.clip(0.82 * base_prob + 0.18 * temporal_anom, 0.01, 0.99))
        frame_full_probs.append(round(combined_full, 4))

    # Build timeline telemetry and aggregate DetectorOutputs with Top-K Peak-Weighted Aggregation
    timeline: list[FrameTelemetry] = []
    for f_pos, (frame_idx, ts, _) in enumerate(frames):
        updated_faces = [
            FaceBox(
                track_id=fb.track_id,
                bbox=fb.bbox,
                fake_prob=tracklet_crop_scores.get((fb.track_id, f_pos), 0.5),
                confidence=fb.confidence,
            )
            for fb in per_frame_faces[f_pos]
        ]
        timeline.append(
            FrameTelemetry(
                frame_idx=frame_idx,
                timestamp_sec=ts,
                full_frame_fake_prob=frame_full_probs[f_pos],
                optical_flow_jitter=flow_jitters[f_pos],
                embedding_drift=emb_drifts[f_pos],
                faces=updated_faces,
            )
        )

    outputs: list[DetectorOutput] = []
    if genconvit_entry and genconvit_entry.enabled:
        if face_tracks_summary:
            track_scores = [t.peak_fake_prob for t in face_tracks_summary]
            gc_score = top_k_peak_weighted_aggregation(track_scores)
            outputs.append(
                DetectorOutput(
                    model_id="genconvit_ed_vae",
                    slot="TrackA",
                    raw_score=gc_score,
                    confidence=0.90,
                    latency_ms=sum(o.latency_ms for o in genconvit_track_outputs),
                    status="success",
                    faces_detected=len(face_tracks_summary),
                )
            )
        else:
            outputs.append(
                DetectorOutput(
                    model_id="genconvit_ed_vae",
                    slot="TrackA",
                    raw_score=None,
                    confidence=0.0,
                    latency_ms=0,
                    status="skipped",
                    faces_detected=0,
                    metadata={"reason": "no_faces_detected"},
                )
            )

    if m3_entry and m3_entry.enabled:
        if m3_frame_scores:
            outputs.append(
                DetectorOutput(
                    model_id="siglip_face",
                    slot="M3",
                    raw_score=top_k_peak_weighted_aggregation(m3_frame_scores),
                    confidence=0.91,
                    latency_ms=18 * len(m3_frame_scores),
                    status="success",
                    faces_detected=len(face_tracks_summary),
                )
            )
        else:
            outputs.append(
                DetectorOutput(
                    model_id="siglip_face",
                    slot="M3",
                    raw_score=None,
                    confidence=0.0,
                    latency_ms=0,
                    status="skipped",
                    faces_detected=0,
                )
            )

    if m1_entry and m1_entry.enabled:
        outputs.append(
            DetectorOutput(
                model_id="siglip_dinov2",
                slot="M1",
                raw_score=top_k_peak_weighted_aggregation(m1_scores) if m1_scores else 0.5,
                confidence=0.92,
                latency_ms=m1_lat,
                status="success",
            )
        )

    if m2_entry and m2_entry.enabled:
        outputs.append(
            DetectorOutput(
                model_id="community_vit",
                slot="M2",
                raw_score=top_k_peak_weighted_aggregation(m2_scores) if m2_scores else 0.5,
                confidence=0.90,
                latency_ms=m2_lat,
                status="success",
            )
        )

    # Generate representative keyframe visual artifacts (peak suspicious frame)
    peak_pos = int(np.argmax(frame_full_probs)) if frame_full_probs else 0
    rep_img = raw_imgs[peak_pos] if raw_imgs else Image.new("RGB", (320, 240))
    rep_heatmaps: list[HeatmapArtifact] = []
    if m1_entry and m1_entry.detector is not None:
        h1 = m1_entry.detector.explain(rep_img)
        if h1 is not None:
            rep_heatmaps.append(h1)

    visuals = generate_visual_artifacts(
        job_id=job_id,
        image=rep_img,
        artifacts_dir=settings.artifacts_dir,
        heatmaps=rep_heatmaps,
        save_original=False,
    )
    # Also copy/serve source video URL at /artifacts/{job_id}/source{ext} for HTML5 video player
    video_ext = file_path.suffix.lower() or ".mp4"
    video_copy_path = art_job_dir / f"video{video_ext}"
    if not video_copy_path.exists():
        video_copy_path.write_bytes(file_path.read_bytes())
    visuals.original_url = f"/artifacts/{job_id}/video{video_ext}"

    telemetry = VideoTelemetry(
        duration_sec=duration_sec,
        fps=fps,
        sampled_frames=len(frames),
        temporal_consistency_score=coherence_score,
        face_tracks=face_tracks_summary,
        timeline=timeline,
    )

    # Explicit frame memory release before returning
    raw_imgs.clear()
    frames.clear()
    active_tracks.clear()
    gc.collect()

    return VideoPipelineResult(
        quality=quality,
        outputs=outputs,
        telemetry=telemetry,
        visual_artifacts=visuals,
    )
