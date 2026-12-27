import type { SuspectedType, VerdictTier } from "./types";

export const VERDICT_META: Record<
  VerdictTier,
  { label: string; color: string; bgClass: string; textClass: string; borderClass: string }
> = {
  VERIFIED_AUTHENTIC: {
    label: "VERIFIED AUTHENTIC",
    color: "#10B981",
    bgClass: "bg-emerald-500/15",
    textClass: "text-emerald-400",
    borderClass: "border-emerald-500/40",
  },
  LIKELY_REAL: {
    label: "LIKELY REAL",
    color: "#14B8A6",
    bgClass: "bg-teal-500/15",
    textClass: "text-teal-400",
    borderClass: "border-teal-500/40",
  },
  INCONCLUSIVE: {
    label: "INCONCLUSIVE",
    color: "#F59E0B",
    bgClass: "bg-amber-500/15",
    textClass: "text-amber-400",
    borderClass: "border-amber-500/40",
  },
  LIKELY_MANIPULATED: {
    label: "LIKELY MANIPULATED",
    color: "#F97316",
    bgClass: "bg-orange-500/15",
    textClass: "text-orange-400",
    borderClass: "border-orange-500/40",
  },
  HIGH_CONFIDENCE_FAKE: {
    label: "HIGH CONFIDENCE FAKE",
    color: "#EF4444",
    bgClass: "bg-red-500/15",
    textClass: "text-red-400",
    borderClass: "border-red-500/40",
  },
};

export const VERDICT_PLAIN_SUMMARY: Record<VerdictTier, string> = {
  VERIFIED_AUTHENTIC: "Signed by a trusted camera with no strong signs of AI editing.",
  LIKELY_REAL: "Looks consistent with real camera media; no strong AI cues found.",
  INCONCLUSIVE: "Signals are mixed or image quality is too low to be sure — review carefully.",
  LIKELY_MANIPULATED: "Multiple checks detected signs of AI generation or editing.",
  HIGH_CONFIDENCE_FAKE: "Strong evidence of synthetic media or explicit AI disclosure.",
};

export const SLOT_FRIENDLY_LABELS: Record<string, string> = {
  M1: "General AI Check",
  M2: "Broad Model Check",
  M3: "Face Swap Check",
  M4: "Splice / Edit Check",
  TrackA: "Video Face Track",
};

export const SUSPECTED_TYPE_LABELS: Record<SuspectedType, string> = {
  FULL_AI_GENERATION: "Full AI Generation",
  FACE_MANIPULATION: "Face Manipulation / Swap",
  LOCAL_INPAINTING_OR_SPLICE: "Localized Inpainting / Splice",
  SYNTHETIC_VIDEO_GENERATION: "Synthetic Video Generation",
  NONE_DETECTED: "No Manipulation Detected",
};

export function formatPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return `${(val * 100).toFixed(digits)}%`;
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
