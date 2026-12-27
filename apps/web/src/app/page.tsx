"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileVideo,
  Globe,
  ImageIcon,
  Play,
  ScanSearch,
  Sparkles,
  UploadCloud,
  X,
  Zap,
} from "lucide-react";
import { PipelineStepper } from "@/components/ingest/PipelineStepper";
import { HelpTip } from "@/components/ui/HelpTip";
import { fetchDemos, fetchHistory, startAnalysis } from "@/lib/api";
import { VERDICT_META, formatBytes, formatPct } from "@/lib/formatters";
import { useAnalysisStream } from "@/lib/useAnalysisStream";
import type { AnalysisMode, DemoItem } from "@/lib/types";

const DEMO_EXPECTED_FRIENDLY: Record<string, string> = {
  VERIFIED_AUTHENTIC: "Expected: Authentic",
  HIGH_CONFIDENCE_FAKE: "Expected: AI / Fake",
  LIKELY_MANIPULATED: "Expected: Edited",
  "LIKELY_REAL / INCONCLUSIVE": "Expected: Low-Quality Real",
};

export default function WorkspacePage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [ingestTab, setIngestTab] = useState<"upload" | "url">("upload");
  const [mode, setMode] = useState<AnalysisMode>("deep");
  const [enableTta, setEnableTta] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [showGuideStrip, setShowGuideStrip] = useState(true);

  useEffect(() => {
    try {
      if (window.localStorage.getItem("verilens_welcome_dismissed") === "1") {
        setShowGuideStrip(false);
      }
    } catch {
      // ignore storage access issues
    }
  }, []);

  function dismissGuideStrip() {
    setShowGuideStrip(false);
    try {
      window.localStorage.setItem("verilens_welcome_dismissed", "1");
    } catch {
      // ignore storage access issues
    }
  }

  const { data: demos = [] } = useQuery({
    queryKey: ["demos"],
    queryFn: fetchDemos,
  });

  const { data: recentHistory } = useQuery({
    queryKey: ["recent-history"],
    queryFn: () => fetchHistory({ page: 1, page_size: 3 }),
  });

  const handleComplete = useCallback(
    (jobId: string) => {
      setTimeout(() => {
        router.push(`/analysis/${encodeURIComponent(jobId)}`);
      }, 280);
    },
    [router]
  );

  const stream = useAnalysisStream(activeJobId, handleComplete);

  async function submitFile(file: File) {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const resp = await startAnalysis({ file, mode, enableTta });
      setActiveJobId(resp.job_id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitUrl(e: React.FormEvent) {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const resp = await startAnalysis({ url: urlInput.trim(), mode, enableTta });
      setActiveJobId(resp.job_id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "URL fetch failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function runDemo(demo: DemoItem) {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const resp = await startAnalysis({ demoId: demo.id, mode, enableTta });
      setActiveJobId(resp.job_id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to start demo");
    } finally {
      setSubmitting(false);
    }
  }

  const recentItems = recentHistory?.items ?? [];

  return (
    <div className="space-y-6">
      {/* Friendly Hero Header */}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            Check if a photo or video is real or AI-altered
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-zinc-400">
            Upload your own file, paste a public link, or click any example below. You&apos;ll get
            a clear verdict, a reliability score, and visual proof showing where edits were found.
          </p>
        </div>

        {/* Scan Mode & Accuracy Controls */}
        <div className="vl-card flex flex-wrap items-center gap-3 rounded-xl p-3">
          <div className="flex items-center rounded-lg bg-zinc-900 p-1 border border-zinc-800">
            <button
              type="button"
              onClick={() => setMode("fast")}
              title="Quick check with core detectors"
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === "fast"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Zap className="h-3.5 w-3.5" /> Fast Scan
            </button>
            <button
              type="button"
              onClick={() => setMode("deep")}
              title="Full scan with all detectors and detailed visual maps"
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === "deep"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" /> Deep Scan
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none px-1.5">
            <input
              type="checkbox"
              checked={enableTta}
              onChange={(e) => setEnableTta(e.target.checked)}
              className="accent-emerald-400 h-3.5 w-3.5"
            />
            <span>Extra accuracy check</span>
            <HelpTip
              align="right"
              text="Also tests flipped and slightly cropped copies (TTA) to check if the result stays consistent. Slightly slower, higher confidence."
            />
          </label>
        </div>
      </section>

      {/* Dismissible 3-Step First-Time Guide */}
      {showGuideStrip && (
        <section
          data-testid="welcome-steps-strip"
          className="vl-card relative rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-4"
        >
          <button
            type="button"
            onClick={dismissGuideStrip}
            aria-label="Dismiss quick guide"
            className="absolute right-3 top-3 rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>

          <p className="text-[11px] font-mono-tech uppercase tracking-wider text-emerald-400 mb-3">
            New here? How it works in 3 simple steps
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pr-6">
            <div className="flex items-start gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
                <UploadCloud className="h-3.5 w-3.5" />
              </span>
              <div>
                <p className="text-xs font-semibold text-zinc-100">1. Add a photo or video</p>
                <p className="text-[11px] text-zinc-400">
                  Drag a file below or pick one of the 6 ready-made examples.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-sky-300">
                <ScanSearch className="h-3.5 w-3.5" />
              </span>
              <div>
                <p className="text-xs font-semibold text-zinc-100">2. Automatic multi-check</p>
                <p className="text-[11px] text-zinc-400">
                  VeriLens checks camera signatures, quality, AI models, and edits.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
              </span>
              <div>
                <p className="text-xs font-semibold text-zinc-100">3. See verdict & visual proof</p>
                <p className="text-[11px] text-zinc-400">
                  Drag the heatmap slider, inspect flagged faces, or export a PDF.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Ingestion Zone */}
      <section className="vl-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIngestTab("upload")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                ingestTab === "upload"
                  ? "bg-zinc-800 text-zinc-100 border border-zinc-700"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <UploadCloud className="h-3.5 w-3.5" /> Upload a File
            </button>
            <button
              type="button"
              onClick={() => setIngestTab("url")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                ingestTab === "url"
                  ? "bg-zinc-800 text-zinc-100 border border-zinc-700"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Globe className="h-3.5 w-3.5" /> Paste a Link
            </button>
          </div>
          <span className="text-[11px] text-zinc-500">
            {mode === "deep"
              ? "Deep Scan: Full checks + visual heatmaps & report"
              : "Fast Scan: Quick screening using core detectors"}
          </span>
        </div>

        {ingestTab === "upload" ? (
          <div
            data-testid="upload-dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) submitFile(f);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center cursor-pointer transition-colors ${
              dragging
                ? "border-emerald-400 bg-emerald-500/10"
                : "border-zinc-700 hover:border-emerald-500/50 bg-zinc-900/40"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) submitFile(f);
              }}
            />
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <UploadCloud className="h-6 w-6" />
            </div>
            <p className="mt-3.5 text-sm font-semibold text-zinc-100">
              {submitting
                ? "Uploading and starting your check..."
                : "Drag and drop a photo or video here"}
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="mt-3 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 transition-colors"
            >
              Choose a file from your device
            </button>
            <p className="mt-2.5 text-[11px] font-mono-tech text-zinc-500">
              Photos up to {formatBytes(25 * 1024 * 1024)} (JPG, PNG, WEBP) · Videos up to{" "}
              {formatBytes(250 * 1024 * 1024)} (MP4, MOV, WEBM)
            </p>
          </div>
        ) : (
          <form onSubmit={submitUrl} className="space-y-2 py-4">
            <p className="text-xs text-zinc-400">
              Paste a direct public link to an image or video file (e.g., ending in .jpg, .png, or .mp4).
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="url"
                required
                placeholder="https://example.com/media/sample.jpg"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none font-mono-tech"
              />
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
              >
                {submitting ? "Fetching..." : "Check this link"}
              </button>
            </div>
          </form>
        )}

        {errorMsg && (
          <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Live SSE Pipeline Stepper */}
      {activeJobId && <PipelineStepper jobId={activeJobId} stream={stream} />}

      {/* Quick Recent Checks Strip */}
      {recentItems.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-mono-tech uppercase tracking-wider text-zinc-400">
              <Clock className="h-3.5 w-3.5" /> Your Recent Checks
            </h2>
            <Link href="/history" className="text-xs text-emerald-400 hover:underline flex items-center gap-1">
              View all history <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {recentItems.map((item) => {
              const vMeta = item.verdict_tier ? VERDICT_META[item.verdict_tier] : null;
              return (
                <Link
                  key={item.job_id}
                  href={`/analysis/${encodeURIComponent(item.job_id)}`}
                  className="vl-card flex items-center gap-3 rounded-xl p-3 hover:border-zinc-600 transition-colors"
                >
                  {item.thumbnail_url ? (
                    <img
                      src={item.thumbnail_url}
                      alt=""
                      className="h-10 w-10 rounded-md object-cover border border-zinc-800 shrink-0"
                    />
                  ) : (
                    <div className="h-10 w-10 rounded-md bg-zinc-900 border border-zinc-800 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-zinc-100">{item.filename}</p>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] font-mono-tech">
                      <span className={vMeta?.textClass ?? "text-zinc-400"}>
                        {vMeta ? vMeta.label : item.status}
                      </span>
                      {item.fake_probability !== null && (
                        <span className="text-zinc-500">{formatPct(item.fake_probability, 0)}</span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Curated Demo Gallery with Visual Previews */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            Don&apos;t have a file handy? Try an example
          </h2>
          <p className="text-xs text-zinc-400">
            Click any sample below to watch VeriLens analyze it live and explore a complete report.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {demos.map((demo) => (
            <div
              key={demo.id}
              data-testid={`demo-card-${demo.id}`}
              className="vl-card rounded-xl overflow-hidden flex flex-col justify-between hover:border-emerald-500/40 transition-colors group"
            >
              <div>
                {/* Visual Thumbnail Preview */}
                <div className="relative h-32 w-full bg-zinc-950 overflow-hidden border-b border-zinc-800/80">
                  {demo.media_type === "image" ? (
                    <img
                      src={demo.preview_url}
                      alt={demo.title}
                      className="h-full w-full object-cover opacity-85 group-hover:opacity-100 group-hover:scale-[1.02] transition-all"
                    />
                  ) : (
                    <div className="relative h-full w-full">
                      <video
                        src={`${demo.preview_url}#t=0.1`}
                        muted
                        playsInline
                        preload="auto"
                        className="h-full w-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white">
                          <Play className="h-4 w-4 ml-0.5" />
                        </span>
                      </span>
                    </div>
                  )}

                  <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md border border-black/30 bg-zinc-950/85 px-2 py-0.5 text-[10px] font-mono-tech uppercase text-zinc-200 backdrop-blur-sm">
                    {demo.media_type === "video" ? (
                      <FileVideo className="h-3 w-3 text-sky-400" />
                    ) : (
                      <ImageIcon className="h-3 w-3 text-emerald-400" />
                    )}
                    {demo.media_type}
                  </span>

                  <span className="absolute right-2.5 top-2.5 rounded-md border border-black/30 bg-zinc-950/85 px-2 py-0.5 text-[10px] font-mono-tech text-zinc-300 backdrop-blur-sm">
                    {DEMO_EXPECTED_FRIENDLY[demo.expected_signal] ?? demo.expected_signal}
                  </span>
                </div>

                <div className="p-4">
                  <h3 className="text-sm font-semibold text-zinc-100">{demo.title}</h3>
                  <p className="mt-1 text-xs text-zinc-400 leading-relaxed">{demo.subtitle}</p>
                </div>
              </div>

              <div className="px-4 pb-4">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => runDemo(demo)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900/90 px-3 py-2 text-xs font-medium text-zinc-100 hover:border-emerald-500/50 hover:bg-emerald-500/15 hover:text-emerald-300 transition-colors"
                >
                  <Play className="h-3.5 w-3.5" />
                  Run Forensic Inspection
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
