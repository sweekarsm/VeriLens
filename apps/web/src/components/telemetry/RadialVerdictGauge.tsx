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
    <div className="vl-card cp-corners rounded-lg p-5 space-y-4" data-testid="verdict-gauge">
      <div className="flex items-center justify-between gap-2">
        <span
          className="flex items-center gap-1.5 font-pixel text-[11px] uppercase"
          style={{ color: "var(--cp-cyan)" }}
        >
          Overall Verdict
          <HelpTip
            align="left"
            text="Combines all active detectors, image quality, and camera signature checks into a 5-tier verdict."
          />
        </span>
        <span
          className={`rounded border px-2.5 py-0.5 text-[10px] font-mono-tech font-bold uppercase ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
        >
          {meta.label}
        </span>
      </div>

      <p className="text-xs leading-relaxed" style={{ color: "var(--vl-text-secondary)" }}>
        {VERDICT_PLAIN_SUMMARY[verdict.tier]}
      </p>

      {/* Highlighted Retro LED AI Risk Banner */}
      <div
        className="relative overflow-hidden rounded-md border-2 p-3.5 transition-all"
        style={{
          borderColor: meta.color,
          backgroundColor: "var(--vl-led-bg)",
          boxShadow: `0 0 22px -6px ${meta.color}88, inset 0 2px 8px rgba(0,0,0,0.55)`,
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 items-center justify-center rounded border border-white/25 text-white shadow-sm"
              style={{ backgroundColor: meta.color }}
            >
              {isHighRisk ? <Flame className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
            </span>
            <div>
              <span
                className="block font-pixel text-[10px] uppercase tracking-wider"
                style={{ color: meta.color }}
              >
                AI Risk Level
              </span>
              <span className="text-[11px] font-mono-tech text-[#8eb0d4]">
                Margin ± {(verdict.uncertainty_margin * 100).toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="text-right">
            <span
              className="font-pixel text-2xl sm:text-3xl tracking-tight"
              style={{ color: meta.color, textShadow: `0 0 12px ${meta.color}88` }}
            >
              {formatPct(verdict.fake_probability, 1)}
            </span>
          </div>
        </div>

        <div className="mt-3">
          <div
            className="relative h-2.5 w-full rounded-sm overflow-visible"
            style={{
              background:
                "linear-gradient(90deg, #5ef2b6 0%, #5cc8ff 30%, #ffb454 58%, #ff7b54 80%, #ff5d78 100%)",
            }}
          >
            <motion.div
              initial={{ left: "0%" }}
              animate={{ left: `${riskPctDisplay}%` }}
              transition={{ duration: 0.85, ease: "easeOut" }}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-4 w-4 rounded-sm border-2 border-white shadow-md"
              style={{ backgroundColor: meta.color }}
            />
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] font-mono-tech text-[#8eb0d4]">
            <span>0% REAL</span>
            <span>50% MIXED</span>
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
              stroke="rgba(92, 200, 255, 0.18)"
              strokeWidth="12"
            />
            <motion.circle
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke={meta.color}
              strokeWidth="12"
              strokeLinecap="butt"
              strokeDasharray={circumference}
              initial={{ strokeDashoffset: circumference }}
              animate={{ strokeDashoffset }}
              transition={{ duration: 0.9, ease: "easeOut" }}
              style={{ filter: `drop-shadow(0 0 8px ${meta.color}88)` }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span
              className="font-pixel text-lg tracking-tight"
              style={{ color: meta.color }}
            >
              {formatPct(verdict.fake_probability, 1)}
            </span>
            <span
              className="mt-1 rounded px-2 py-0.5 text-[9px] font-pixel uppercase tracking-wider"
              style={{
                backgroundColor: `${meta.color}26`,
                color: meta.color,
                border: `1px solid ${meta.color}66`,
              }}
            >
              AI Risk
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-2.5 text-xs">
          <div className="vl-surface-subtle rounded-md p-2.5">
            <span className="flex items-center gap-1 text-[10px] font-mono-tech uppercase text-zinc-400">
              Reliability
              <HelpTip
                align="right"
                text="Measures how trustworthy this check is based on detector agreement and media quality."
              />
            </span>
            <div className="mt-1 flex items-center justify-between">
              <span className="font-mono-tech text-sm font-bold text-zinc-100">
                {formatPct(verdict.reliability_score, 0)}
              </span>
              <span
                className={`text-[10px] font-pixel ${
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
                  ? "MED"
                  : "LOW"}
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-sm bg-[#060d1b]/60">
              <div
                className="h-full transition-all"
                style={{
                  width: `${Math.round(verdict.reliability_score * 100)}%`,
                  backgroundColor: "var(--cp-mint)",
                }}
              />
            </div>
          </div>

          <div className="vl-surface-subtle rounded-md p-2.5">
            <span className="text-[10px] font-mono-tech uppercase text-zinc-400">
              Likely Type
            </span>
            <p className="mt-0.5 font-bold text-zinc-100">
              {SUSPECTED_TYPE_LABELS[verdict.suspected_type] ?? verdict.suspected_type}
            </p>
            <p className="mt-0.5 text-[10px] font-mono-tech text-zinc-500">
              {verdict.fusion_method}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
