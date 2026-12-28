"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  FileVideo,
  Globe,
  ImageIcon,
  Layers,
  Play,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  X,
  Zap,
} from "lucide-react";
import { PipelineStepper } from "@/components/ingest/PipelineStepper";
import { HelpTip } from "@/components/ui/HelpTip";
import { fetchDemos, fetchHealth, fetchHistory, startAnalysis } from "@/lib/api";
import { VERDICT_META, formatBytes, formatPct } from "@/lib/formatters";
import { useAnalysisStream } from "@/lib/useAnalysisStream";
import type { AnalysisMode, DemoItem } from "@/lib/types";

const DEMO_EXPECTED_BADGE: Record<string, { label: string; styleClass: string }> = {
  VERIFIED_AUTHENTIC: {
    label: "AUTHENTIC",
    styleClass: "bg-[#5ef2b6] text-[#051520] border-[#a7f3d0]",
  },
  HIGH_CONFIDENCE_FAKE: {
    label: "AI / FAKE",
    styleClass: "bg-[#ff5d78] text-white border-[#fda4af]",
  },
  LIKELY_MANIPULATED: {
    label: "EDITED",
    styleClass: "bg-[#ffb454] text-[#1a1204] border-[#fde68a]",
  },
  "LIKELY_REAL / INCONCLUSIVE": {
    label: "LOW-RES REAL",
    styleClass: "bg-[#5cc8ff] text-[#051520] border-[#bae6fd]",
  },
};

const FAQ_ITEMS = [
  {
    q: "How does VeriLens tell if a photo or video is AI-generated?",
    a: "VeriLens combines camera provenance checks (C2PA Content Credentials and metadata), multiple specialized AI-detection models, and visual forensics like Error Level Analysis (ELA) and 2D FFT frequency inspection to produce a single Real vs AI verdict with an AI Risk score.",
  },
  {
    q: "Which file formats and sizes are supported?",
    a: "You can upload photos (JPG, PNG, WEBP up to 25 MB) or videos (MP4, MOV, WEBM up to 250 MB), or paste a direct public link to a media file.",
  },
  {
    q: "What is the difference between Fast Scan and Deep Scan?",
    a: "Fast Scan runs core detectors for quick screening. Deep Scan activates the full model ensemble and renders high-detail visual heatmaps, split comparisons, ELA, and 2D FFT views.",
  },
  {
    q: "What does the AI Risk percentage mean?",
    a: "It shows the calibrated probability that the uploaded photo or video was generated or altered by AI, paired with an uncertainty margin and a clear Real (green) or AI (red) final result.",
  },
];

const FAQ_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ_ITEMS.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.a,
    },
  })),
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
  const [openFaq, setOpenFaq] = useState<number | null>(0);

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

  const { data: health } = useQuery({
    queryKey: ["health"],
    queryFn: fetchHealth,
    retry: 1,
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
  const totalScans = recentHistory?.total ?? 0;
  const loadedModels = health?.loaded_models ?? 5;

  return (
    <div className="space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_JSON_LD) }}
      />

      {/* ── Retro Cyberpunk Hero & LED Lab Telemetry Deck ── */}
      <section aria-labelledby="hero-heading" className="vl-card cp-corners rounded-lg p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <span className="vl-glass-pill mb-3 inline-flex items-center gap-2 rounded px-3 py-1 text-[10px] font-pixel uppercase">
              <span className="h-2 w-2 rounded-full bg-[#5ef2b6] shadow-[0_0_8px_#5ef2b6]" />
              AI &amp; Deepfake Detector · Instant Scan
            </span>

            <h1
              id="hero-heading"
              className="vl-hero-title text-2xl sm:text-4xl font-bold leading-tight tracking-tight"
            >
              Check if a photo or video is real or AI-altered
            </h1>

            <p className="mt-3 text-sm sm:text-base leading-relaxed" style={{ color: "var(--vl-text-secondary)" }}>
              Drop any image or video, paste a public link, or test a sample cartridge below.
              VeriLens scans camera signatures, pixel anomalies, and AI models to give you a clear{" "}
              <strong style={{ color: "var(--cp-mint)" }}>Real</strong> or{" "}
              <strong style={{ color: "var(--cp-coral)" }}>AI</strong> verdict in seconds.
            </p>
          </div>

          {/* Seven-Segment LED Readout Panel echoing the 000000 counter in the lab background */}
          <div className="flex flex-col gap-3 shrink-0 sm:min-w-[290px]">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="cp-led-box rounded-md px-3.5 py-2.5">
                <span className="block text-[9px] font-mono-tech uppercase tracking-widest opacity-80">
                  SCANS LOGGED
                </span>
                <span className="font-pixel text-lg sm:text-xl tracking-widest">
                  {String(totalScans).padStart(6, "0")}
                </span>
              </div>
              <div
                className="rounded-md px-3.5 py-2.5 border-[1.5px]"
                style={{
                  backgroundColor: "var(--vl-led-bg)",
                  borderColor: "rgba(94, 242, 182, 0.45)",
                  boxShadow: "inset 0 2px 6px rgba(0, 0, 0, 0.6)",
                }}
              >
                <span className="block text-[9px] font-mono-tech uppercase tracking-widest text-[#7ea3c9]">
                  ACTIVE ENGINES
                </span>
                <span className="font-pixel text-lg sm:text-xl text-[#5ef2b6] tracking-widest">
                  {String(loadedModels).padStart(2, "0")}/05
                </span>
              </div>
            </div>

            {/* Scan Mode Switcher */}
            <div className="vl-surface-subtle flex flex-wrap items-center justify-between gap-2 rounded-md p-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMode("fast")}
                  title="Quick check with core detectors"
                  className={`flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide transition-all ${
                    mode === "fast"
                      ? "bg-[#ffb454] text-[#1a1204] shadow-sm"
                      : "vl-nav-idle"
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" /> Fast
                </button>
                <button
                  type="button"
                  onClick={() => setMode("deep")}
                  title="Full scan with all detectors and visual heatmaps"
                  className={`flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide transition-all ${
                    mode === "deep"
                      ? "bg-[#5ef2b6] text-[#061321] shadow-sm"
                      : "vl-nav-idle"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" /> Deep
                </button>
              </div>

              <label
                className="flex items-center gap-1.5 text-[11px] font-mono-tech cursor-pointer select-none px-1"
                style={{ color: "var(--vl-text-secondary)" }}
              >
                <input
                  type="checkbox"
                  checked={enableTta}
                  onChange={(e) => setEnableTta(e.target.checked)}
                  className="accent-[#5ef2b6] h-3.5 w-3.5"
                />
                <span>Extra check</span>
                <HelpTip
                  align="right"
                  text="Tests flipped and cropped copies too for extra confidence."
                />
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* ── Dismissible 3-Step Cyber Mission Strip ── */}
      {showGuideStrip && (
        <section
          data-testid="welcome-steps-strip"
          aria-label="How it works in 3 steps"
          className="vl-card rounded-lg p-4 sm:p-5"
        >
          <button
            type="button"
            onClick={dismissGuideStrip}
            aria-label="Dismiss quick guide"
            className="absolute right-3 top-3 rounded p-1 transition-colors hover:bg-[#5cc8ff]/15"
            style={{ color: "var(--vl-muted)" }}
          >
            <X className="h-3.5 w-3.5" />
          </button>

          <p
            className="font-pixel text-[11px] uppercase mb-3.5"
            style={{ color: "var(--cp-cyan)" }}
          >
            &gt; Quick Start · 3 Simple Steps
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pr-6">
            <div className="vl-surface-subtle flex items-start gap-3 rounded-md p-3 border-l-4 border-l-[#5cc8ff]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#5cc8ff]/15 text-[#5cc8ff] font-pixel text-xs">
                01
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--vl-text)" }}>
                  Add Media
                </p>
                <p className="text-xs mt-0.5" style={{ color: "var(--vl-muted)" }}>
                  Upload a photo/video, paste a link, or pick a sample below.
                </p>
              </div>
            </div>

            <div className="vl-surface-subtle flex items-start gap-3 rounded-md p-3 border-l-4 border-l-[#5ef2b6]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#5ef2b6]/15 text-[#5ef2b6] font-pixel text-xs">
                02
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--vl-text)" }}>
                  Cyber Scan
                </p>
                <p className="text-xs mt-0.5" style={{ color: "var(--vl-muted)" }}>
                  VeriLens inspects camera data, pixel edits, and AI signals.
                </p>
              </div>
            </div>

            <div className="vl-surface-subtle flex items-start gap-3 rounded-md p-3 border-l-4 border-l-[#ffb454]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#ffb454]/15 text-[#ffb454] font-pixel text-xs">
                03
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--vl-text)" }}>
                  Real or AI
                </p>
                <p className="text-xs mt-0.5" style={{ color: "var(--vl-muted)" }}>
                  See a highlighted AI Risk score, heatmaps, and clear verdict.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ── Main Upload / URL Scan Deck ── */}
      <section aria-label="Upload media to scan" className="vl-card cp-corners rounded-lg p-5 sm:p-6">
        <div
          className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b"
          style={{ borderColor: "var(--vl-border)" }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIngestTab("upload")}
              className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wide transition-all ${
                ingestTab === "upload" ? "vl-nav-active" : "vl-nav-idle"
              }`}
            >
              <UploadCloud className="h-3.5 w-3.5" /> Upload File
            </button>
            <button
              type="button"
              onClick={() => setIngestTab("url")}
              className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wide transition-all ${
                ingestTab === "url" ? "vl-nav-active" : "vl-nav-idle"
              }`}
            >
              <Globe className="h-3.5 w-3.5" /> Paste Link
            </button>
          </div>

          <span className="text-[11px] font-mono-tech uppercase" style={{ color: "var(--cp-mint)" }}>
            {mode === "deep" ? "● DEEP SCAN + HEATMAPS" : "● FAST SCREENING"}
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
            className={`relative overflow-hidden vl-surface-subtle flex flex-col items-center justify-center rounded-md border-2 border-dashed px-6 py-12 text-center cursor-pointer transition-all ${
              dragging
                ? "!border-[#5ef2b6] bg-[#5ef2b6]/10 shadow-[0_0_28px_rgba(94,242,182,0.22)]"
                : "hover:!border-[#5ef2b6]/70"
            }`}
          >
            {/* Animated retro scanner beam */}
            <div aria-hidden="true" className="cp-drop-scanline pointer-events-none" />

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

            <div
              className="relative flex h-14 w-14 items-center justify-center rounded-md border-2"
              style={{
                borderColor: "var(--cp-mint)",
                backgroundColor: "rgba(94, 242, 182, 0.12)",
                color: "var(--cp-mint)",
                boxShadow: "0 0 22px rgba(94, 242, 182, 0.22)",
              }}
            >
              <UploadCloud className="h-7 w-7" />
            </div>

            <p
              className="relative mt-4 text-base sm:text-lg font-bold tracking-tight"
              style={{ color: "var(--vl-text)" }}
            >
              {submitting
                ? "UPLOADING TO LAB..."
                : "Drag & drop a photo or video here"}
            </p>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="relative mt-4 rounded-md px-6 py-2.5 text-xs font-pixel uppercase cp-btn-primary"
            >
              Choose File ▸
            </button>

            <p
              className="relative mt-3.5 text-[11px] font-mono-tech"
              style={{ color: "var(--vl-muted)" }}
            >
              JPG · PNG · WEBP (max {formatBytes(25 * 1024 * 1024)}) &nbsp;|&nbsp; MP4 · MOV · WEBM (max{" "}
              {formatBytes(250 * 1024 * 1024)})
            </p>
          </div>
        ) : (
          <form onSubmit={submitUrl} className="space-y-3 py-4">
            <label htmlFor="media-url-input" className="block text-xs font-mono-tech" style={{ color: "var(--vl-text-secondary)" }}>
              &gt; Paste a direct public link to an image or video (.jpg, .png, .webp, .mp4):
            </label>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                id="media-url-input"
                type="url"
                required
                placeholder="https://example.com/media/sample.jpg"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className="vl-surface-subtle flex-1 rounded-md px-3.5 py-2.5 text-sm font-mono-tech focus:border-[#5ef2b6] focus:outline-none"
                style={{ color: "var(--vl-text)" }}
              />
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md px-5 py-2.5 text-xs font-pixel uppercase disabled:opacity-50 cp-btn-primary"
              >
                {submitting ? "FETCHING..." : "SCAN LINK ▸"}
              </button>
            </div>
          </form>
        )}

        {errorMsg && (
          <div className="mt-4 rounded-md border-2 border-[#ff5d78]/60 bg-[#ff5d78]/15 px-4 py-2.5 text-xs font-mono-tech text-[#ff5d78]">
            [ERROR] {errorMsg}
          </div>
        )}
      </section>

      {/* Live SSE Pipeline Stepper */}
      {activeJobId && <PipelineStepper jobId={activeJobId} stream={stream} />}

      {/* Recent Checks Strip */}
      {recentItems.length > 0 && (
        <section aria-labelledby="recent-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="recent-heading"
              className="flex items-center gap-2 font-pixel text-xs uppercase"
              style={{ color: "var(--cp-cyan)" }}
            >
              <Clock className="h-3.5 w-3.5" /> Recent Scans
            </h2>
            <Link
              href="/history"
              className="text-xs font-mono-tech font-semibold hover:underline flex items-center gap-1"
              style={{ color: "var(--cp-mint)" }}
            >
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {recentItems.map((item) => {
              const vMeta = item.verdict_tier ? VERDICT_META[item.verdict_tier] : null;
              return (
                <Link
                  key={item.job_id}
                  href={`/analysis/${encodeURIComponent(item.job_id)}`}
                  className="vl-card flex items-center gap-3 rounded-md p-3 hover:border-[#5ef2b6] transition-all"
                >
                  {item.thumbnail_url ? (
                    <img
                      src={item.thumbnail_url}
                      alt={`Thumbnail for ${item.filename}`}
                      className="h-11 w-11 rounded object-cover border shrink-0"
                      style={{ borderColor: "var(--vl-border)" }}
                    />
                  ) : (
                    <div className="vl-surface-subtle h-11 w-11 rounded shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold" style={{ color: "var(--vl-text)" }}>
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

      {/* ── Demo Cartridge Gallery ── */}
      <section aria-labelledby="demos-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="demos-heading"
              className="font-pixel text-base sm:text-lg uppercase"
              style={{ color: "var(--vl-text)" }}
            >
              Sample Test Cartridges
            </h2>
            <p className="text-xs sm:text-sm mt-1" style={{ color: "var(--vl-muted)" }}>
              No file handy? Load any ready-made photo or video to test the lab live.
            </p>
          </div>
          <span className="text-[11px] font-mono-tech uppercase" style={{ color: "var(--cp-amber)" }}>
            [{demos.length} LOADED]
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {demos.map((demo, idx) => {
            const badge = DEMO_EXPECTED_BADGE[demo.expected_signal] ?? {
              label: demo.expected_signal,
              styleClass: "bg-[#3a5f8f] text-white border-white/25",
            };
            return (
              <article
                key={demo.id}
                data-testid={`demo-card-${demo.id}`}
                className="vl-card rounded-lg overflow-hidden flex flex-col justify-between hover:border-[#5ef2b6] hover:-translate-y-0.5 transition-all group"
              >
                <div>
                  <div
                    className="relative h-36 w-full bg-[#060d1b] overflow-hidden border-b-2"
                    style={{ borderColor: "var(--vl-border)" }}
                  >
                    {demo.media_type === "image" ? (
                      <img
                        src={demo.preview_url}
                        alt={`${demo.title} — ${demo.subtitle}`}
                        className="h-full w-full object-cover opacity-90 group-hover:opacity-100 group-hover:scale-[1.03] transition-all"
                      />
                    ) : (
                      <div className="relative h-full w-full">
                        <video
                          src={`${demo.preview_url}#t=0.1`}
                          muted
                          playsInline
                          preload="auto"
                          aria-label={demo.title}
                          className="h-full w-full object-cover opacity-85 group-hover:opacity-100 transition-opacity"
                        />
                        <span className="absolute inset-0 flex items-center justify-center bg-black/30">
                          <span className="flex h-10 w-10 items-center justify-center rounded-md border-2 border-[#5ef2b6] bg-[#060d1b]/80 text-[#5ef2b6] shadow-lg">
                            <Play className="h-4 w-4 ml-0.5" />
                          </span>
                        </span>
                      </div>
                    )}

                    <span className="vl-media-overlay absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded border border-[#5cc8ff]/45 bg-[#060d1b]/85 px-2 py-0.5 text-[10px] font-mono-tech uppercase text-[#eaf6ff]">
                      {demo.media_type === "video" ? (
                        <FileVideo className="h-3 w-3 text-[#5cc8ff]" />
                      ) : (
                        <ImageIcon className="h-3 w-3 text-[#5ef2b6]" />
                      )}
                      {demo.media_type}
                    </span>

                    <span
                      className={`absolute right-2.5 top-2.5 rounded border px-2 py-0.5 text-[10px] font-pixel uppercase shadow-sm ${badge.styleClass}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  <div className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[10px] font-mono-tech uppercase"
                        style={{ color: "var(--cp-cyan)" }}
                      >
                        CASE #{String(idx + 1).padStart(2, "0")}
                      </span>
                    </div>
                    <h3 className="mt-1 text-sm font-bold" style={{ color: "var(--vl-text)" }}>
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
                    className="vl-surface-subtle flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-pixel uppercase hover:bg-[#5ef2b6] hover:text-[#061321] hover:border-[#5ef2b6] transition-all"
                    style={{ color: "var(--vl-text)" }}
                  >
                    <Play className="h-3.5 w-3.5" />
                    Run Forensic Inspection
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* ── SEO-Rich Features Overview ── */}
      <section aria-labelledby="features-heading" className="space-y-4 pt-2">
        <h2
          id="features-heading"
          className="font-pixel text-base sm:text-lg uppercase"
          style={{ color: "var(--vl-text)" }}
        >
          Inside the Forensic Engine
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="vl-card rounded-lg p-5">
            <ShieldCheck className="h-6 w-6" style={{ color: "var(--cp-mint)" }} />
            <h3 className="mt-3 text-sm font-bold uppercase tracking-wide" style={{ color: "var(--vl-text)" }}>
              Camera Credentials (C2PA)
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--vl-muted)" }}>
              Verifies cryptographic C2PA Content Credentials, EXIF camera data, AI generation
              metadata chunks, and input quality in under a second.
            </p>
          </div>
          <div className="vl-card rounded-lg p-5">
            <ScanSearch className="h-6 w-6" style={{ color: "var(--cp-cyan)" }} />
            <h3 className="mt-3 text-sm font-bold uppercase tracking-wide" style={{ color: "var(--vl-text)" }}>
              Multi-Model AI Ensemble
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--vl-muted)" }}>
              Combines specialized image, face-swap, and temporal video detectors with calibrated
              weighting so you get a reliable Real vs AI verdict.
            </p>
          </div>
          <div className="vl-card rounded-lg p-5">
            <Eye className="h-6 w-6" style={{ color: "var(--cp-amber)" }} />
            <h3 className="mt-3 text-sm font-bold uppercase tracking-wide" style={{ color: "var(--vl-text)" }}>
              Visual Heatmaps &amp; Proof
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--vl-muted)" }}>
              Drag the Split Compare slider, inspect Error Level Analysis (ELA) and 2D FFT spectra,
              and export complete PDF or JSON audit reports.
            </p>
          </div>
        </div>
      </section>

      {/* ── Accessible FAQ Section (paired with FAQPage JSON-LD) ── */}
      <section aria-labelledby="faq-heading" className="vl-card rounded-lg p-5 sm:p-6">
        <div className="flex items-center gap-2 mb-4">
          <Layers className="h-4 w-4" style={{ color: "var(--cp-cyan)" }} />
          <h2
            id="faq-heading"
            className="font-pixel text-sm sm:text-base uppercase"
            style={{ color: "var(--vl-text)" }}
          >
            Frequently Asked Questions
          </h2>
        </div>

        <div className="divide-y" style={{ borderColor: "var(--vl-border)" }}>
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={item.q} className="py-3" style={{ borderColor: "var(--vl-border)" }}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between gap-4 text-left text-sm font-semibold"
                  style={{ color: "var(--vl-text)" }}
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform ${
                      isOpen ? "rotate-180" : ""
                    }`}
                    style={{ color: "var(--cp-mint)" }}
                  />
                </button>
                {isOpen && (
                  <p className="mt-2 text-xs sm:text-sm leading-relaxed" style={{ color: "var(--vl-muted)" }}>
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-4 pt-3 border-t flex items-center justify-between gap-3 text-xs" style={{ borderColor: "var(--vl-border)", color: "var(--vl-muted)" }}>
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5" style={{ color: "var(--cp-mint)" }} />
            Free local lab · No account required
          </span>
          <Link href="/batch" className="font-mono-tech hover:underline" style={{ color: "var(--cp-cyan)" }}>
            Scan up to 50 files in Batch →
          </Link>
        </div>
      </section>
    </div>
  );
}
