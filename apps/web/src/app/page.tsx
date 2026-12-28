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

const DEMO_EXPECTED_BADGE: Record<string, { label: string; badgeClass: string }> = {
  VERIFIED_AUTHENTIC: {
    label: "Expected: Authentic",
    badgeClass: "bg-emerald-500/85 text-white border-emerald-300/40",
  },
  HIGH_CONFIDENCE_FAKE: {
    label: "Expected: AI / Fake",
    badgeClass: "bg-rose-500/85 text-white border-rose-300/40",
  },
  LIKELY_MANIPULATED: {
    label: "Expected: Edited",
    badgeClass: "bg-amber-500/90 text-slate-950 border-amber-200/40",
  },
  "LIKELY_REAL / INCONCLUSIVE": {
    label: "Expected: Low-Quality Real",
    badgeClass: "bg-sky-500/85 text-white border-sky-200/40",
  },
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
      {/* Clean Hero Header */}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <span className="vl-glass-pill mb-2.5 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-mono-tech uppercase tracking-wider text-indigo-400">
            <Sparkles className="h-3 w-3 text-fuchsia-400" />
            AI &amp; Media Authenticity Check
          </span>
          <h1 className="vl-hero-title text-2xl sm:text-3xl font-bold tracking-tight">
            Check if a photo or video is real or AI-altered
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm" style={{ color: "var(--vl-text-secondary)" }}>
            Upload a file, paste a link, or pick a ready-made sample below. Get a simple verdict,
            confidence score, and visual proof in seconds.
          </p>
        </div>

        {/* Simple Scan Mode Controls */}
        <div className="vl-card flex flex-wrap items-center gap-3 rounded-xl p-2.5">
          <div className="vl-surface-subtle flex items-center rounded-lg p-1 gap-1">
            <button
              type="button"
              onClick={() => setMode("fast")}
              title="Quick check with core detectors"
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
                mode === "fast"
                  ? "bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm"
                  : "vl-nav-idle"
              }`}
            >
              <Zap className="h-3.5 w-3.5" /> Fast Scan
            </button>
            <button
              type="button"
              onClick={() => setMode("deep")}
              title="Full scan with all detectors and visual heatmaps"
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
                mode === "deep"
                  ? "bg-gradient-to-r from-sky-500 via-indigo-500 to-violet-500 text-white shadow-sm"
                  : "vl-nav-idle"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" /> Deep Scan
            </button>
          </div>

          <label
            className="flex items-center gap-2 text-xs cursor-pointer select-none px-1.5"
            style={{ color: "var(--vl-text-secondary)" }}
          >
            <input
              type="checkbox"
              checked={enableTta}
              onChange={(e) => setEnableTta(e.target.checked)}
              className="accent-indigo-500 h-3.5 w-3.5"
            />
            <span>Extra accuracy</span>
            <HelpTip
              align="right"
              text="Tests flipped and cropped copies too so the verdict is extra reliable."
            />
          </label>
        </div>
      </section>

      {/* Colorful 3-Step First-Time Guide */}
      {showGuideStrip && (
        <section
          data-testid="welcome-steps-strip"
          className="vl-card relative rounded-2xl p-4"
        >
          <button
            type="button"
            onClick={dismissGuideStrip}
            aria-label="Dismiss quick guide"
            className="absolute right-3 top-3 rounded-md p-1 transition-colors hover:bg-indigo-500/10"
            style={{ color: "var(--vl-muted)" }}
          >
            <X className="h-3.5 w-3.5" />
          </button>

          <p className="text-[11px] font-mono-tech uppercase tracking-wider text-indigo-500 font-semibold mb-3">
            3 simple steps to verify any media
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pr-6">
            <div className="flex items-start gap-3 rounded-xl border border-sky-500/25 bg-sky-500/[0.07] p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500 text-white shadow-sm">
                <UploadCloud className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-semibold" style={{ color: "var(--vl-text)" }}>
                  1. Add a photo or video
                </p>
                <p className="text-[11px] mt-0.5" style={{ color: "var(--vl-muted)" }}>
                  Drop a file below or click any of the 6 examples.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-violet-500/25 bg-violet-500/[0.07] p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-500 text-white shadow-sm">
                <ScanSearch className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-semibold" style={{ color: "var(--vl-text)" }}>
                  2. Smart multi-check
                </p>
                <p className="text-[11px] mt-0.5" style={{ color: "var(--vl-muted)" }}>
                  Checks camera data, image quality, and AI patterns.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500 text-white shadow-sm">
                <CheckCircle2 className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-semibold" style={{ color: "var(--vl-text)" }}>
                  3. Clear verdict &amp; proof
                </p>
                <p className="text-[11px] mt-0.5" style={{ color: "var(--vl-muted)" }}>
                  View color-coded results, heatmaps, or export PDF.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Ingestion Card */}
      <section className="vl-card rounded-2xl p-5 sm:p-6">
        <div
          className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b"
          style={{ borderColor: "var(--vl-border)" }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIngestTab("upload")}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all ${
                ingestTab === "upload" ? "vl-nav-active shadow-sm" : "vl-nav-idle"
              }`}
            >
              <UploadCloud className="h-3.5 w-3.5" /> Upload a File
            </button>
            <button
              type="button"
              onClick={() => setIngestTab("url")}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all ${
                ingestTab === "url" ? "vl-nav-active shadow-sm" : "vl-nav-idle"
              }`}
            >
              <Globe className="h-3.5 w-3.5" /> Paste a Link
            </button>
          </div>
          <span className="text-[11px]" style={{ color: "var(--vl-muted)" }}>
            {mode === "deep"
              ? "Deep Scan: Full checks + visual heatmaps"
              : "Fast Scan: Quick screening"}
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
            className={`vl-surface-subtle flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center cursor-pointer transition-all ${
              dragging
                ? "!border-sky-500 bg-sky-500/10 shadow-[0_0_28px_rgba(14,165,233,0.2)]"
                : "hover:!border-indigo-400"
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
            <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 via-indigo-500 to-fuchsia-500 text-white shadow-lg shadow-indigo-500/25">
              <UploadCloud className="h-6 w-6" />
            </div>
            <p className="mt-4 text-sm font-semibold" style={{ color: "var(--vl-text)" }}>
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
              className="mt-3 rounded-lg bg-gradient-to-r from-sky-500 via-indigo-500 to-fuchsia-500 px-5 py-2.5 text-xs font-semibold text-white hover:brightness-110 transition-all shadow-md shadow-indigo-500/25"
            >
              Choose a file from your device
            </button>
            <p className="mt-3 text-[11px] font-mono-tech" style={{ color: "var(--vl-muted)" }}>
              Photos up to {formatBytes(25 * 1024 * 1024)} (JPG, PNG, WEBP) · Videos up to{" "}
              {formatBytes(250 * 1024 * 1024)} (MP4, MOV, WEBM)
            </p>
          </div>
        ) : (
          <form onSubmit={submitUrl} className="space-y-3 py-4">
            <p className="text-xs" style={{ color: "var(--vl-muted)" }}>
              Paste a direct public link to an image or video file (e.g., ending in .jpg, .png, or .mp4).
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="url"
                required
                placeholder="https://example.com/media/sample.jpg"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className="vl-surface-subtle flex-1 rounded-lg px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none font-mono-tech"
                style={{ color: "var(--vl-text)" }}
              />
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-gradient-to-r from-sky-500 via-indigo-500 to-fuchsia-500 px-5 py-2.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50 transition-all shadow-md shadow-indigo-500/25"
              >
                {submitting ? "Fetching..." : "Check this link"}
              </button>
            </div>
          </form>
        )}

        {errorMsg && (
          <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-500 font-medium">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Live SSE Pipeline Stepper */}
      {activeJobId && <PipelineStepper jobId={activeJobId} stream={stream} />}

      {/* Recent Checks Strip */}
      {recentItems.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2
              className="flex items-center gap-1.5 text-xs font-mono-tech uppercase tracking-wider"
              style={{ color: "var(--vl-muted)" }}
            >
              <Clock className="h-3.5 w-3.5 text-indigo-400" /> Your Recent Checks
            </h2>
            <Link
              href="/history"
              className="text-xs font-medium text-indigo-500 hover:underline flex items-center gap-1"
            >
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
                  className="vl-card flex items-center gap-3 rounded-xl p-3 hover:border-indigo-400/50 transition-all"
                >
                  {item.thumbnail_url ? (
                    <img
                      src={item.thumbnail_url}
                      alt=""
                      className="h-10 w-10 rounded-lg object-cover border shrink-0"
                      style={{ borderColor: "var(--vl-border)" }}
                    />
                  ) : (
                    <div className="vl-surface-subtle h-10 w-10 rounded-lg shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold" style={{ color: "var(--vl-text)" }}>
                      {item.filename}
                    </p>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] font-mono-tech">
                      <span className={vMeta?.textClass ?? ""} style={!vMeta ? { color: "var(--vl-muted)" } : undefined}>
                        {vMeta ? vMeta.label : item.status}
                      </span>
                      {item.fake_probability !== null && (
                        <span style={{ color: "var(--vl-muted)" }}>
                          {formatPct(item.fake_probability, 0)}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Colorful Example Gallery */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight" style={{ color: "var(--vl-text)" }}>
            Don&apos;t have a file handy? Try an example
          </h2>
          <p className="text-xs mt-0.5" style={{ color: "var(--vl-muted)" }}>
            Click any sample below to watch VeriLens analyze it live.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {demos.map((demo) => {
            const badge = DEMO_EXPECTED_BADGE[demo.expected_signal] ?? {
              label: demo.expected_signal,
              badgeClass: "bg-slate-800/85 text-white border-white/20",
            };
            return (
              <div
                key={demo.id}
                data-testid={`demo-card-${demo.id}`}
                className="vl-card rounded-2xl overflow-hidden flex flex-col justify-between hover:border-indigo-400/60 hover:-translate-y-0.5 transition-all group"
              >
                <div>
                  <div
                    className="relative h-34 w-full bg-slate-950 overflow-hidden border-b"
                    style={{ borderColor: "var(--vl-border)" }}
                  >
                    {demo.media_type === "image" ? (
                      <img
                        src={demo.preview_url}
                        alt={demo.title}
                        className="h-full w-full object-cover opacity-90 group-hover:opacity-100 group-hover:scale-[1.03] transition-all"
                      />
                    ) : (
                      <div className="relative h-full w-full">
                        <video
                          src={`${demo.preview_url}#t=0.1`}
                          muted
                          playsInline
                          preload="auto"
                          className="h-full w-full object-cover opacity-85 group-hover:opacity-100 transition-opacity"
                        />
                        <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/30 bg-black/55 text-white shadow-lg">
                            <Play className="h-4 w-4 ml-0.5" />
                          </span>
                        </span>
                      </div>
                    )}

                    <span className="vl-media-overlay absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-white/20 bg-slate-950/80 px-2.5 py-0.5 text-[10px] font-mono-tech uppercase text-white backdrop-blur-sm">
                      {demo.media_type === "video" ? (
                        <FileVideo className="h-3 w-3 text-sky-400" />
                      ) : (
                        <ImageIcon className="h-3 w-3 text-fuchsia-400" />
                      )}
                      {demo.media_type}
                    </span>

                    <span
                      className={`absolute right-2.5 top-2.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold backdrop-blur-sm shadow-sm ${badge.badgeClass}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  <div className="p-4">
                    <h3 className="text-sm font-semibold" style={{ color: "var(--vl-text)" }}>
                      {demo.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--vl-muted)" }}>
                      {demo.subtitle}
                    </p>
                  </div>
                </div>

                <div className="px-4 pb-4">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => runDemo(demo)}
                    className="vl-surface-subtle flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold hover:bg-gradient-to-r hover:from-sky-500 hover:via-indigo-500 hover:to-violet-500 hover:text-white hover:border-transparent transition-all"
                    style={{ color: "var(--vl-text)" }}
                  >
                    <Play className="h-3.5 w-3.5" />
                    Run Forensic Inspection
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
