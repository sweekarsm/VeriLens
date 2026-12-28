"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  Cpu,
  Eye,
  History,
  Layers,
  ScanSearch,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import { VERDICT_META, VERDICT_PLAIN_SUMMARY } from "@/lib/formatters";
import type { VerdictTier } from "@/lib/types";

interface QuickGuideModalProps {
  open: boolean;
  onClose: () => void;
}

const VERDICT_ORDER: VerdictTier[] = [
  "VERIFIED_AUTHENTIC",
  "LIKELY_REAL",
  "INCONCLUSIVE",
  "LIKELY_MANIPULATED",
  "HIGH_CONFIDENCE_FAKE",
];

export function QuickGuideModal({ open, onClose }: QuickGuideModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={onClose}
          data-testid="quick-guide-modal"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.18 }}
            className="vl-card relative max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 via-indigo-500 to-fuchsia-500 text-white shadow-md shadow-indigo-500/25">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">How to use VeriLens</h2>
                  <p className="text-xs text-zinc-400">
                    A quick plain-English guide to checking if an image or video is real or AI-altered.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close guide"
                className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 3-Step Flow */}
            <section className="mt-5">
              <h3 className="text-xs font-mono-tech uppercase tracking-wider text-zinc-400">
                Quick Start in 3 Steps
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="vl-card-elevated rounded-xl p-3.5">
                  <UploadCloud className="h-4 w-4 text-emerald-400" />
                  <p className="mt-2 text-xs font-semibold text-zinc-100">1. Add Media</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                    Drop a photo or video, paste a public link, or click any Demo card to test instantly.
                  </p>
                </div>
                <div className="vl-card-elevated rounded-xl p-3.5">
                  <ScanSearch className="h-4 w-4 text-sky-400" />
                  <p className="mt-2 text-xs font-semibold text-zinc-100">2. Automatic Multi-Check</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                    VeriLens inspects camera signatures, image quality, AI detectors, and video movement automatically.
                  </p>
                </div>
                <div className="vl-card-elevated rounded-xl p-3.5">
                  <CheckCircle2 className="h-4 w-4 text-amber-400" />
                  <p className="mt-2 text-xs font-semibold text-zinc-100">3. Review Proof</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                    Read the color verdict, inspect heatmaps or video peaks, and download a PDF/JSON report.
                  </p>
                </div>
              </div>
            </section>

            {/* 5 Verdict Tiers */}
            <section className="mt-6">
              <h3 className="text-xs font-mono-tech uppercase tracking-wider text-zinc-400">
                What the 5 Verdict Colors Mean
              </h3>
              <div className="mt-3 space-y-2">
                {VERDICT_ORDER.map((tier) => {
                  const meta = VERDICT_META[tier];
                  return (
                    <div
                      key={tier}
                      className="flex flex-col gap-1 rounded-lg border border-zinc-800/90 bg-zinc-900/40 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <span
                        className={`inline-flex w-fit rounded-full border px-2.5 py-0.5 text-[10px] font-mono-tech font-semibold ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
                      >
                        {meta.label}
                      </span>
                      <span className="text-xs text-zinc-300">{VERDICT_PLAIN_SUMMARY[tier]}</span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Visual Lab Tools */}
            <section className="mt-6">
              <h3 className="text-xs font-mono-tech uppercase tracking-wider text-zinc-400">
                Understanding the Inspection Views
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
                  <p className="flex items-center gap-1.5 font-semibold text-zinc-100">
                    <Eye className="h-3.5 w-3.5 text-emerald-400" /> Heatmap & Split Slider
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                    Warmer colors (orange/red) mark spots that look more edited or AI-generated. Drag the slider across the photo to compare.
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
                  <p className="flex items-center gap-1.5 font-semibold text-zinc-100">
                    <Layers className="h-3.5 w-3.5 text-sky-400" /> ELA & 2D FFT
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                    <strong>ELA</strong> reveals pasted regions with different compression. <strong>2D FFT</strong> highlights repeating AI frequency patterns.
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
                  <p className="flex items-center gap-1.5 font-semibold text-zinc-100">
                    <History className="h-3.5 w-3.5 text-amber-400" /> Case History & Batch Queue
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                    Compare any two past checks side-by-side in History, or scan up to 50 files at once in Batch Queue.
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
                  <p className="flex items-center gap-1.5 font-semibold text-zinc-100">
                    <Cpu className="h-3.5 w-3.5 text-purple-400" /> Model Observatory
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                    Optional advanced console for toggling individual detectors on/off. Recommended defaults are already set for you.
                  </p>
                </div>
              </div>
            </section>

            <div className="mt-6 flex items-center justify-between border-t border-zinc-800 pt-4">
              <p className="text-[11px] text-zinc-500">
                Tip: Hover or click any <span className="font-mono-tech text-zinc-300">(?)</span> icon across the app for quick explanations.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-gradient-to-r from-sky-500 via-indigo-500 to-fuchsia-500 px-4 py-2 text-xs font-semibold text-white hover:brightness-110 transition-all shadow-md shadow-indigo-500/25"
              >
                Got it, let&apos;s start
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
