"""Canonical Pydantic v2 schemas for VeriLens forensic reports and API contracts."""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class ComputeProfile(str, Enum):
    MOCK = "mock"
    LITE = "lite"
    STANDARD = "standard"


class AnalysisMode(str, Enum):
    FAST = "fast"
    DEEP = "deep"


class C2PAStatus(str, Enum):
    C2PA_VERIFIED_CAMERA = "C2PA_VERIFIED_CAMERA"
    C2PA_AI_DISCLOSED = "C2PA_AI_DISCLOSED"
    C2PA_TAMPERED = "C2PA_TAMPERED"
    C2PA_ABSENT = "C2PA_ABSENT"


class CompressionSeverity(str, Enum):
    NONE = "none"
    LOW = "low"
    MODERATE = "moderate"
    HEAVY = "heavy"


class VerdictTier(str, Enum):
    VERIFIED_AUTHENTIC = "VERIFIED_AUTHENTIC"
    LIKELY_REAL = "LIKELY_REAL"
    INCONCLUSIVE = "INCONCLUSIVE"
    LIKELY_MANIPULATED = "LIKELY_MANIPULATED"
    HIGH_CONFIDENCE_FAKE = "HIGH_CONFIDENCE_FAKE"


VERDICT_COLOR_TOKENS: dict[VerdictTier, str] = {
    VerdictTier.VERIFIED_AUTHENTIC: "#10B981",
    VerdictTier.LIKELY_REAL: "#14B8A6",
    VerdictTier.INCONCLUSIVE: "#F59E0B",
    VerdictTier.LIKELY_MANIPULATED: "#F97316",
    VerdictTier.HIGH_CONFIDENCE_FAKE: "#EF4444",
}


class SuspectedType(str, Enum):
    FULL_AI_GENERATION = "FULL_AI_GENERATION"
    FACE_MANIPULATION = "FACE_MANIPULATION"
    LOCAL_INPAINTING_OR_SPLICE = "LOCAL_INPAINTING_OR_SPLICE"
    SYNTHETIC_VIDEO_GENERATION = "SYNTHETIC_VIDEO_GENERATION"
    NONE_DETECTED = "NONE_DETECTED"


class FaceBox(BaseModel):
    track_id: str = "Face_1"
    bbox: list[int] = Field(..., description="[x, y, width, height] in pixels")
    fake_prob: float = Field(0.5, ge=0.0, le=1.0)
    confidence: float = Field(1.0, ge=0.0, le=1.0)


class QualityProfile(BaseModel):
    resolution: list[int] = Field(..., min_length=2, max_length=2)
    is_low_resolution: bool = False
    blur_score: float = Field(..., ge=0.0, le=1.0, description="Normalized sharpness quality (1=crisp, 0=blurry)")
    laplacian_variance: float = Field(0.0, ge=0.0)
    jpeg_blockiness: float = Field(0.0, ge=0.0, le=1.0)
    compression_severity: CompressionSeverity = CompressionSeverity.LOW
    is_screenshot_or_graphic: bool = False
    critical_quality_failure: bool = False
    notes: list[str] = Field(default_factory=list)


class ProvenanceInfo(BaseModel):
    c2pa_status: C2PAStatus = C2PAStatus.C2PA_ABSENT
    c2pa_signer: str | None = None
    c2pa_generator: str | None = None
    c2pa_assertions: list[str] = Field(default_factory=list)
    container_codec: str | None = None
    exif_summary: dict[str, Any] = Field(default_factory=dict)
    ai_metadata_tags: dict[str, str] = Field(default_factory=dict)
    phash: str | None = None
    metadata_anomalies: list[str] = Field(default_factory=list)


class DetectorOutput(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True, protected_namespaces=())

    model_id: str
    slot: str
    raw_score: float | None = Field(default=None, ge=0.0, le=1.0)
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    latency_ms: int = 0
    status: str = "success"  # success | failed | skipped
    faces_detected: int = 0
    face_boxes: list[FaceBox] = Field(default_factory=list)
    tta_scores: list[float] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None


class HeatmapArtifact(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True, protected_namespaces=())

    model_id: str
    kind: str = "manipulation_heatmap"
    width: int = 0
    height: int = 0
    # Normalized 2D float32 heatmap in [0, 1] serialized as nested list or attached ndarray in memory
    heatmap: Any = None
    description: str = ""


class ModelResult(BaseModel):
    model_config = ConfigDict(protected_namespaces=())

    model_id: str
    slot: str = ""
    display_name: str = ""
    raw_score: float | None = Field(default=None, ge=0.0, le=1.0)
    calibrated_score: float | None = Field(default=None, ge=0.0, le=1.0)
    dynamic_weight: float = Field(default=0.0, ge=0.0, le=1.0)
    latency_ms: int = 0
    status: str = "success"
    error: str | None = None


class Verdict(BaseModel):
    tier: VerdictTier
    color_token: str = ""
    fake_probability: float = Field(..., ge=0.0, le=1.0)
    uncertainty_margin: float = Field(..., ge=0.0, le=1.0)
    reliability_score: float = Field(..., ge=0.0, le=1.0)
    suspected_type: SuspectedType = SuspectedType.NONE_DETECTED
    fusion_method: str = "quality_aware_log_odds"
    explanation_bullets: list[str] = Field(default_factory=list)

    def model_post_init(self, __context: Any) -> None:
        if not self.color_token:
            self.color_token = VERDICT_COLOR_TOKENS[self.tier]


class VisualArtifacts(BaseModel):
    original_url: str | None = None
    thumbnail_url: str | None = None
    heatmap_url: str | None = None
    ela_url: str | None = None
    fft_url: str | None = None


class FaceTrack(BaseModel):
    track_id: str
    frames_present: int = 0
    peak_fake_prob: float = Field(0.0, ge=0.0, le=1.0)
    mean_fake_prob: float = Field(0.0, ge=0.0, le=1.0)
    thumbnail_url: str | None = None


class FrameTelemetry(BaseModel):
    frame_idx: int
    timestamp_sec: float
    full_frame_fake_prob: float = Field(0.0, ge=0.0, le=1.0)
    optical_flow_jitter: float = Field(0.0, ge=0.0)
    embedding_drift: float = Field(0.0, ge=0.0)
    faces: list[FaceBox] = Field(default_factory=list)


class VideoTelemetry(BaseModel):
    duration_sec: float = 0.0
    fps: float = 0.0
    sampled_frames: int = 0
    temporal_consistency_score: float = Field(1.0, ge=0.0, le=1.0)
    face_tracks: list[FaceTrack] = Field(default_factory=list)
    timeline: list[FrameTelemetry] = Field(default_factory=list)


class ForensicReport(BaseModel):
    model_config = ConfigDict(protected_namespaces=())

    job_id: str
    media_type: str  # image | video
    filename: str
    sha256: str
    created_at: datetime | None = None
    mode: AnalysisMode = AnalysisMode.DEEP
    compute_profile: ComputeProfile = ComputeProfile.LITE
    processing_time_ms: int = 0
    status: str = "completed"
    verdict: Verdict
    provenance: ProvenanceInfo
    quality_profile: QualityProfile
    model_results: list[ModelResult] = Field(default_factory=list)
    visual_artifacts: VisualArtifacts = Field(default_factory=VisualArtifacts)
    face_boxes: list[FaceBox] = Field(default_factory=list)
    video_telemetry: VideoTelemetry | None = None


class AnalyzeResponse(BaseModel):
    job_id: str
    status: str = "queued"
    media_type: str
    filename: str
    stream_url: str
    report_url: str


class BatchResponse(BaseModel):
    batch_id: str
    job_ids: list[str]
    total_files: int


class HistoryItem(BaseModel):
    job_id: str
    filename: str
    media_type: str
    sha256: str
    created_at: datetime
    status: str
    verdict_tier: VerdictTier | None = None
    fake_probability: float | None = None
    uncertainty_margin: float | None = None
    reliability_score: float | None = None
    suspected_type: SuspectedType | None = None
    processing_time_ms: int = 0
    thumbnail_url: str | None = None
    batch_id: str | None = None


class HistoryResponse(BaseModel):
    items: list[HistoryItem]
    total: int
    page: int
    page_size: int


class ModelStatusItem(BaseModel):
    id: str
    slot: str
    display_name: str
    modality: str
    role: str
    repo_id: str
    specialty: str
    enabled: bool
    loaded: bool = False
    healthy: bool = True
    requires_face: bool = False
    base_weight: float
    threshold: float
    avg_latency_ms: float = 0.0
    vram_mb: int = 0
    temperature: float = 1.0
    calibration_metrics: dict[str, float] = Field(default_factory=dict)


class ModelPatchRequest(BaseModel):
    model_config = ConfigDict(protected_namespaces=())

    model_id: str | None = None
    enabled: bool | None = None
    threshold: float | None = Field(default=None, ge=0.0, le=1.0)
    base_weight: float | None = Field(default=None, ge=0.0, le=1.0)
    fusion_mode: str | None = None


class FeedbackRequest(BaseModel):
    label: str = Field(..., pattern="^(real|fake|unsure)$")
    notes: str | None = None


class FeedbackResponse(BaseModel):
    job_id: str
    label: str
    recorded_at: datetime
