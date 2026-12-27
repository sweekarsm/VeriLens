"use client";

import { motion } from "framer-motion";
import { HelpTip } from "@/components/ui/HelpTip";
import {
  SUSPECTED_TYPE_LABELS,
  VERDICT_META,
  VERDICT_PLAIN_SUMMARY,
  formatPct,
} from "@/lib/formatters";
import type { Verdict } from "@/lib/types";

export function RadialVerdictGauge({ verdict }: { verdict: Verdict }) {
  const meta = VERDICT_META[verdict.tier];
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.min(1, Math.max(0, verdict.fake_probability));
  const strokeDashoffset = circumference * (1 - pct);

  return (
    <div className="vl-card rounded-xl p-5" data-testid="verdict-gauge">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-mono-tech uppercase tracking-wider text-zinc-400">
          Overall Verdict
          <HelpTip
            align="left"
            text="Combines all active detectors, image quality, and camera signature checks into a 5-tier verdict."
          />
        </span>
        <span
          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-mono-tech font-semibold ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
        >
          {meta.label}
        </span>
      </div>

      <p className="mt-2 text-xs text-zinc-300 leading-relaxed">
        {VERDICT_PLAIN_SUMMARY[verdict.tier]}
      </p>

      <div className="mt-4 flex items-center gap-5">
        <div className="relative h-40 w-40 shrink-0">
          <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
            <circle
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke="rgba(63, 63, 70, 0.45)"
              strokeWidth="12"
            />
            <motion.circle
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke={meta.color}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              initial={{ strokeDashoffset: circumference }}
              animate={{ strokeDashoffset }}
              transition={{ duration: 0.9, ease: "easeOut" }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-2xl font-bold font-mono-tech tracking-tight">
              {formatPct(verdict.fake_probability, 1)}
            </span>
            <span className="text-xs font-mono-tech text-zinc-400">
              ± {(verdict.uncertainty_margin * 100).toFixed(1)}%
            </span>
            <span className="mt-1 text-[10px] uppercase tracking-wider text-zinc-500">
              AI Risk
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-3 text-xs">
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-2.5">
            <span className="flex items-center gap-1 text-[10px] font-mono-tech uppercase text-zinc-400">
              How reliable?
              <HelpTip
                align="right"
                text="Measures how trustworthy this check is based on detector agreement and media quality (sharpness, compression, resolution)."
              />
            </span>
            <div className="mt-1 flex items-center justify-between">
              <span className="font-mono-tech text-sm font-semibold text-zinc-100">
                {formatPct(verdict.reliability_score, 0)}
              </span>
              <span
                className={`text-[11px] font-mono-tech ${
                  verdict.reliability_score >= 0.75
                    ? "text-emerald-400"
                    : verdict.reliability_score >= 0.5
                    ? "text-amber-400"
                    : "text-red-400"
                }`}
              >
                {verdict.reliability_score >= 0.75
                  ? "HIGH"
                  : verdict.reliability_score >= 0.5
                  ? "MODERATE"
                  : "LOW"}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all"
                style={{ width: `${Math.round(verdict.reliability_score * 100)}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-2.5">
            <span className="text-[10px] font-mono-tech uppercase text-zinc-400">
              Most likely type
            </span>
            <p className="mt-0.5 font-medium text-zinc-100">
              {SUSPECTED_TYPE_LABELS[verdict.suspected_type] ?? verdict.suspected_type}
            </p>
            <p className="mt-0.5 text-[10px] font-mono-tech text-zinc-500">
              Method: {verdict.fusion_method}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
