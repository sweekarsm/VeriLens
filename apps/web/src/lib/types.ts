export type ComputeProfile = "mock" | "lite" | "standard";
export type AnalysisMode = "fast" | "deep";

export type C2PAStatus =
  | "C2PA_VERIFIED_CAMERA"
  | "C2PA_AI_DISCLOSED"
  | "C2PA_TAMPERED"
  | "C2PA_ABSENT";

export type CompressionSeverity = "none" | "low" | "moderate" | "heavy";

export type VerdictTier =
  | "VERIFIED_AUTHENTIC"
  | "LIKELY_REAL"
  | "INCONCLUSIVE"
  | "LIKELY_MANIPULATED"
  | "HIGH_CONFIDENCE_FAKE";

export type SuspectedType =
  | "FULL_AI_GENERATION"
  | "FACE_MANIPULATION"
  | "LOCAL_INPAINTING_OR_SPLICE"
  | "SYNTHETIC_VIDEO_GENERATION"
  | "NONE_DETECTED";

export interface FaceBox {
  track_id: string;
  bbox: [number, number, number, number];
  fake_prob: number;
  confidence: number;
}

export interface QualityProfile {
  resolution: [number, number];
  is_low_resolution: boolean;
  blur_score: number;
  laplacian_variance: number;
  jpeg_blockiness: number;
  compression_severity: CompressionSeverity;
  is_screenshot_or_graphic: boolean;
  critical_quality_failure: boolean;
  notes: string[];
}

export interface ProvenanceInfo {
  c2pa_status: C2PAStatus;
  c2pa_signer: string | null;
  c2pa_generator: string | null;
  c2pa_assertions: string[];
  container_codec: string | null;
  exif_summary: Record<string, unknown>;
  ai_metadata_tags: Record<string, string>;
  phash: string | null;
  metadata_anomalies: string[];
}

export interface ModelResult {
  model_id: string;
  slot: string;
  display_name: string;
  raw_score: number | null;
  calibrated_score: number | null;
  dynamic_weight: number;
  latency_ms: number;
  status: string;
  error: string | null;
}

export interface Verdict {
  tier: VerdictTier;
  color_token: string;
  fake_probability: number;
  uncertainty_margin: number;
  reliability_score: number;
  suspected_type: SuspectedType;
  fusion_method: string;
  explanation_bullets: string[];
}

export interface VisualArtifacts {
  original_url: string | null;
  thumbnail_url: string | null;
  heatmap_url: string | null;
  ela_url: string | null;
  fft_url: string | null;
}

export interface FaceTrack {
  track_id: string;
  frames_present: number;
  peak_fake_prob: number;
  mean_fake_prob: number;
  thumbnail_url: string | null;
}

export interface FrameTelemetry {
  frame_idx: number;
  timestamp_sec: number;
  full_frame_fake_prob: number;
  optical_flow_jitter: number;
  embedding_drift: number;
  faces: FaceBox[];
}

export interface VideoTelemetry {
  duration_sec: number;
  fps: number;
  sampled_frames: number;
  temporal_consistency_score: number;
  face_tracks: FaceTrack[];
  timeline: FrameTelemetry[];
}

export interface ForensicReport {
  job_id: string;
  media_type: "image" | "video";
  filename: string;
  sha256: string;
  created_at: string | null;
  mode: AnalysisMode;
  compute_profile: ComputeProfile;
  processing_time_ms: number;
  status: string;
  verdict: Verdict;
  provenance: ProvenanceInfo;
  quality_profile: QualityProfile;
  model_results: ModelResult[];
  visual_artifacts: VisualArtifacts;
  face_boxes: FaceBox[];
  video_telemetry: VideoTelemetry | null;
}

export interface AnalyzeResponse {
  job_id: string;
  status: string;
  media_type: string;
  filename: string;
  stream_url: string;
  report_url: string;
}

export interface BatchResponse {
  batch_id: string;
  job_ids: string[];
  total_files: number;
}

export interface HistoryItem {
  job_id: string;
  filename: string;
  media_type: "image" | "video";
  sha256: string;
  created_at: string;
  status: string;
  verdict_tier: VerdictTier | null;
  fake_probability: number | null;
  uncertainty_margin: number | null;
  reliability_score: number | null;
  suspected_type: SuspectedType | null;
  processing_time_ms: number;
  thumbnail_url: string | null;
  batch_id: string | null;
}

export interface HistoryResponse {
  items: HistoryItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface ModelStatusItem {
  id: string;
  slot: string;
  display_name: string;
  modality: string;
  role: string;
  repo_id: string;
  specialty: string;
  enabled: boolean;
  loaded: boolean;
  healthy: boolean;
  requires_face: boolean;
  base_weight: number;
  threshold: number;
  avg_latency_ms: number;
  vram_mb: number;
  temperature: number;
  calibration_metrics: Record<string, number>;
}

export interface ModelsResponse {
  compute_profile: ComputeProfile;
  fusion_mode: string;
  models: ModelStatusItem[];
}

export interface DemoItem {
  id: string;
  title: string;
  subtitle: string;
  media_type: "image" | "video";
  filename: string;
  expected_signal: string;
  tags: string[];
  preview_url: string;
}
