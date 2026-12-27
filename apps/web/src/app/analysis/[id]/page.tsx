"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, ShieldAlert } from "lucide-react";
import { ImageForensicInspector } from "@/components/image-lab/ImageForensicInspector";
import { TelemetryRail } from "@/components/telemetry/TelemetryRail";
import { VideoForensicStudio } from "@/components/video-lab/VideoForensicStudio";
import { fetchReport } from "@/lib/api";
import { formatTimestamp } from "@/lib/formatters";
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
        <div>
          {report.media_type === "video" ? (
            <VideoForensicStudio report={report} />
          ) : (
            <ImageForensicInspector report={report} />
          )}
        </div>
        <div>
          <TelemetryRail report={report} />
        </div>
      </div>
    </div>
  );
}
