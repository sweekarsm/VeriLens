"use client";

import { motion } from "framer-motion";
import { Flame, ShieldCheck } from "lucide-react";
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
  const radius = 62;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.min(1, Math.max(0, verdict.fake_probability));
  const strokeDashoffset = circumference * (1 - pct);
  const riskPctDisplay = Math.round(pct * 100);
  const isHighRisk = pct >= 0.5;

  return (
    <div className="vl-card rounded-2xl p-5 space-y-4" data-testid="verdict-gauge">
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

      <p className="text-xs leading-relaxed" style={{ color: "var(--vl-text-secondary)" }}>
        {VERDICT_PLAIN_SUMMARY[verdict.tier]}
      </p>

      {/* Highlighted AI Risk Banner */}
      <div
        className="relative overflow-hidden rounded-xl border p-3.5 transition-all"
        style={{
          borderColor: `${meta.color}66`,
          background: `linear-gradient(135deg, ${meta.color}22 0%, ${meta.color}0a 60%, transparent 100%)`,
          boxShadow: `0 8px 26px -12px ${meta.color}66`,
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 items-center justify-center rounded-lg text-white shadow-sm"
              style={{ backgroundColor: meta.color }}
            >
              {isHighRisk ? <Flame className="h-4.5 w-4.5" /> : <ShieldCheck className="h-4.5 w-4.5" />}
            </span>
            <div>
              <span
                className="block text-[10px] font-mono-tech font-semibold uppercase tracking-wider"
                style={{ color: meta.color }}
              >
                Highlighted AI Risk
              </span>
              <span className="text-[11px]" style={{ color: "var(--vl-muted)" }}>
                Margin ± {(verdict.uncertainty_margin * 100).toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="text-right">
            <span
              className="text-2xl sm:text-3xl font-extrabold font-mono-tech tracking-tight"
              style={{ color: meta.color }}
            >
              {formatPct(verdict.fake_probability, 1)}
            </span>
          </div>
        </div>

        {/* Spectrum Risk Bar */}
        <div className="mt-3">
          <div
            className="relative h-2 w-full rounded-full overflow-visible"
            style={{
              background:
                "linear-gradient(90deg, #10B981 0%, #14B8A6 28%, #F59E0B 55%, #F97316 78%, #EF4444 100%)",
            }}
          >
            <motion.div
              initial={{ left: "0%" }}
              animate={{ left: `${riskPctDisplay}%` }}
              transition={{ duration: 0.85, ease: "easeOut" }}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-4 w-4 rounded-full border-2 border-white shadow-md"
              style={{ backgroundColor: meta.color }}
            />
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] font-mono-tech" style={{ color: "var(--vl-muted)" }}>
            <span>0% Real</span>
            <span>50% Mixed</span>
            <span>100% AI</span>
          </div>
        </div>
      </div>

      {/* Radial Gauge + Reliability / Type */}
      <div className="flex items-center gap-4">
        <div className="relative h-36 w-36 shrink-0">
          <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
            <circle
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke="rgba(148, 163, 184, 0.22)"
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
              style={{ filter: `drop-shadow(0 0 8px ${meta.color}88)` }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span
              className="text-xl font-extrabold font-mono-tech tracking-tight"
              style={{ color: meta.color }}
            >
              {formatPct(verdict.fake_probability, 1)}
            </span>
            <span
              className="mt-1 rounded-full px-2 py-0.5 text-[9px] font-mono-tech font-bold uppercase tracking-wider"
              style={{
                backgroundColor: `${meta.color}24`,
                color: meta.color,
                border: `1px solid ${meta.color}55`,
              }}
            >
              AI Risk
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-2.5 text-xs">
          <div className="vl-surface-subtle rounded-xl p-2.5">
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
                className={`text-[11px] font-mono-tech font-semibold ${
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
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-500/25">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${Math.round(verdict.reliability_score * 100)}%` }}
              />
            </div>
          </div>

          <div className="vl-surface-subtle rounded-xl p-2.5">
            <span className="text-[10px] font-mono-tech uppercase text-zinc-400">
              Most likely type
            </span>
            <p className="mt-0.5 font-semibold text-zinc-100">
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
