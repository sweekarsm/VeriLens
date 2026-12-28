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
      <div className="vl-card rounded-xl p-12 flex flex-col items-center justify-center text-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
        <p className="mt-4 text-sm font-medium text-zinc-200">
          Processing forensic report ({jobId})...
        </p>
        <p className="mt-1 text-xs font-mono-tech text-zinc-500">
          Awaiting Layer 1/2/3 completion and visual artifact rendering
        </p>
      </div>
    );
  }

  if (error || !data || !isForensicReport(data)) {
    return (
      <div className="vl-card rounded-xl p-8 flex flex-col items-center text-center">
        <ShieldAlert className="h-8 w-8 text-red-400" />
        <p className="mt-3 text-sm font-medium text-red-300">
          {error instanceof Error ? error.message : "Unable to load forensic report."}
        </p>
        <Link
          href="/"
          className="mt-4 rounded-lg border border-zinc-700 px-4 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
        >
          Return to Workspace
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Workspace
          </Link>
          <div>
            <h1 className="text-base sm:text-lg font-semibold tracking-tight">{report.filename}</h1>
            <p className="text-xs font-mono-tech text-zinc-400">
              JOB {report.job_id} · {report.media_type.toUpperCase()} · {formatTimestamp(report.created_at)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono-tech">
          <span className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-zinc-300">
            PROFILE: {report.compute_profile.toUpperCase()}
          </span>
          <span className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-zinc-300">
            {report.processing_time_ms}ms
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

          {/* Simple Overall Result Banner below media viewer */}
          <div
            data-testid="simple-verdict-banner"
            className={`vl-card rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 border-2 transition-all ${
              isAiVerdict
                ? "border-red-500/60 bg-red-500/[0.10] shadow-[0_12px_36px_-14px_rgba(239,68,68,0.45)]"
                : "border-emerald-500/60 bg-emerald-500/[0.10] shadow-[0_12px_36px_-14px_rgba(16,185,129,0.45)]"
            }`}
          >
            <div className="flex items-center gap-4">
              <div
                className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-white shadow-lg ${
                  isAiVerdict
                    ? "bg-gradient-to-br from-red-500 to-rose-600 shadow-red-500/30"
                    : "bg-gradient-to-br from-emerald-500 to-green-600 shadow-emerald-500/30"
                }`}
              >
                {isAiVerdict ? (
                  <Sparkles className="h-7 w-7" />
                ) : (
                  <CheckCircle2 className="h-7 w-7" />
                )}
              </div>

              <div>
                <span
                  className="block text-[11px] font-mono-tech uppercase tracking-wider"
                  style={{ color: "var(--vl-muted)" }}
                >
                  Overall Result
                </span>
                <p
                  className={`text-3xl sm:text-4xl font-extrabold tracking-tight ${
                    isAiVerdict ? "text-red-500" : "text-emerald-500"
                  }`}
                >
                  {isAiVerdict ? "AI" : "Real"}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:items-end gap-1">
              <span
                className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-mono-tech font-semibold ${verdictMeta.bgClass} ${verdictMeta.textClass} ${verdictMeta.borderClass}`}
              >
                {verdictMeta.label}
              </span>
              <span className="text-xs font-mono-tech" style={{ color: "var(--vl-muted)" }}>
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
