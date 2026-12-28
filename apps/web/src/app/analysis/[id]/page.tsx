"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Loader2, ShieldAlert, Sparkles } from "lucide-react";
import { ImageForensicInspector } from "@/components/image-lab/ImageForensicInspector";
import { TelemetryRail } from "@/components/telemetry/TelemetryRail";
import { VideoForensicStudio } from "@/components/video-lab/VideoForensicStudio";
import { fetchReport } from "@/lib/api";
import { VERDICT_META, formatPct, formatTimestamp } from "@/lib/formatters";
import type { ForensicReport } from "@/lib/types";

function isForensicReport(data: unknown): data is ForensicReport {
  return Boolean(data && typeof data === "object" && "verdict" in data);
}

export default function AnalysisDetailPage() {
  const params = useParams<{ id: string }>();
  const jobId = params?.id ?? "";

  const { data, isLoading, error } = useQuery({
    queryKey: ["report", jobId],
    queryFn: () => fetchReport(jobId),
    enabled: Boolean(jobId),
    refetchInterval: (query) => {
      const val = query.state.data;
      return isForensicReport(val) ? false : 750;
    },
  });

  if (isLoading || (data && !isForensicReport(data))) {
    return (
      <div className="vl-card cp-corners rounded-lg p-12 flex flex-col items-center justify-center text-center">
        <Loader2 className="h-8 w-8 animate-spin" style={{ color: "var(--cp-mint)" }} />
        <p className="mt-4 font-pixel text-sm uppercase text-zinc-100">
          Analyzing media ({jobId})...
        </p>
        <p className="mt-1.5 text-xs font-mono-tech text-zinc-400">
          Running detectors and rendering heatmaps
        </p>
      </div>
    );
  }

  if (error || !data || !isForensicReport(data)) {
    return (
      <div className="vl-card rounded-lg p-8 flex flex-col items-center text-center">
        <ShieldAlert className="h-8 w-8" style={{ color: "var(--cp-coral)" }} />
        <p className="mt-3 text-sm font-semibold" style={{ color: "var(--cp-coral)" }}>
          {error instanceof Error ? error.message : "Unable to load forensic report."}
        </p>
        <Link href="/" className="mt-4 rounded-md px-4 py-2 text-xs font-pixel uppercase cp-btn-primary">
          Return to Scan Lab
        </Link>
      </div>
    );
  }

  const report = data;
  const isAiVerdict =
    report.verdict.tier === "HIGH_CONFIDENCE_FAKE" ||
    report.verdict.tier === "LIKELY_MANIPULATED" ||
    (report.verdict.tier === "INCONCLUSIVE" && report.verdict.fake_probability >= 0.5);
  const verdictMeta = VERDICT_META[report.verdict.tier];

  return (
    <div className="space-y-5">
      {/* Top Breadcrumb Bar */}
      <div className="vl-card rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="vl-surface-subtle flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold uppercase hover:border-[var(--cp-mint)] transition-colors"
            style={{ color: "var(--vl-text)" }}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </Link>
          <div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight" style={{ color: "var(--vl-text)" }}>
              {report.filename}
            </h1>
            <p className="text-[11px] font-mono-tech text-zinc-400">
              JOB {report.job_id} · {report.media_type.toUpperCase()} · {formatTimestamp(report.created_at)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono-tech">
          <span className="vl-surface-subtle rounded px-2.5 py-1 text-zinc-200">
            {report.compute_profile.toUpperCase()}
          </span>
          <span className="cp-led-box rounded px-2.5 py-1 font-semibold">
            {report.processing_time_ms}MS
          </span>
        </div>
      </div>

      {/* 65% / 35% Two-Column Forensic Studio Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[65%_minmax(0,1fr)] items-start">
        <div className="space-y-5">
          {report.media_type === "video" ? (
            <VideoForensicStudio report={report} />
          ) : (
            <ImageForensicInspector report={report} />
          )}

          {/* Retro LED Overall Result Marquee Banner: Real (green) / AI (red) */}
          <div
            data-testid="simple-verdict-banner"
            className="vl-card cp-corners rounded-lg p-6 flex flex-wrap items-center justify-between gap-4 border-2"
            style={{
              borderColor: isAiVerdict ? "#ef4444" : "#10b981",
              backgroundColor: isAiVerdict
                ? "rgba(239, 68, 68, 0.14)"
                : "rgba(16, 185, 129, 0.14)",
              boxShadow: isAiVerdict
                ? "0 0 28px -8px rgba(239, 68, 68, 0.55), 5px 5px 0 rgba(5, 12, 25, 0.72)"
                : "0 0 28px -8px rgba(16, 185, 129, 0.55), 5px 5px 0 rgba(5, 12, 25, 0.72)",
            }}
          >
            <div className="flex items-center gap-4">
              <div
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border-2 border-white/30 text-white shadow-lg"
                style={{
                  backgroundColor: isAiVerdict ? "#ef4444" : "#10b981",
                }}
              >
                {isAiVerdict ? (
                  <Sparkles className="h-7 w-7" />
                ) : (
                  <CheckCircle2 className="h-7 w-7" />
                )}
              </div>

              <div>
                <span
                  className="block text-[10px] font-mono-tech uppercase tracking-[0.2em]"
                  style={{ color: "var(--vl-muted)" }}
                >
                  Overall Verdict
                </span>
                <p
                  className="font-pixel text-3xl sm:text-4xl tracking-wide"
                  style={{
                    color: isAiVerdict ? "#ef4444" : "#10b981",
                    textShadow: isAiVerdict
                      ? "0 0 14px rgba(239, 68, 68, 0.5)"
                      : "0 0 14px rgba(16, 185, 129, 0.5)",
                  }}
                >
                  {isAiVerdict ? "AI" : "Real"}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:items-end gap-1.5">
              <span
                className={`inline-flex items-center rounded border px-3 py-1 text-[11px] font-mono-tech font-bold uppercase ${verdictMeta.bgClass} ${verdictMeta.textClass} ${verdictMeta.borderClass}`}
              >
                {verdictMeta.label}
              </span>
              <span className="text-xs font-mono-tech" style={{ color: "var(--vl-text-secondary)" }}>
                AI Risk: {formatPct(report.verdict.fake_probability, 1)}
              </span>
            </div>
          </div>
        </div>

        <div>
          <TelemetryRail report={report} />
        </div>
      </div>
    </div>
  );
}
