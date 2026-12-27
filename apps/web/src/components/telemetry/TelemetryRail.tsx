"use client";

import { useState } from "react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FileJson,
  FileText,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  HelpCircle,
} from "lucide-react";
import { HelpTip } from "@/components/ui/HelpTip";
import { submitFeedback } from "@/lib/api";
import { SLOT_FRIENDLY_LABELS, formatPct } from "@/lib/formatters";
import type { ForensicReport } from "@/lib/types";
import { RadialVerdictGauge } from "./RadialVerdictGauge";

export function TelemetryRail({ report }: { report: ForensicReport }) {
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [feedbackSent, setFeedbackSent] = useState<string | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);

  const chartData = report.model_results.map((m) => ({
    name: m.slot || m.model_id,
    fullName: m.display_name || m.model_id,
    calibratedPct:
      m.calibrated_score !== null ? Number((m.calibrated_score * 100).toFixed(1)) : 0,
    rawPct: m.raw_score !== null ? Number((m.raw_score * 100).toFixed(1)) : 0,
    weightPct: Number((m.dynamic_weight * 100).toFixed(1)),
    latencyMs: m.latency_ms,
    status: m.status,
  }));

  async function handleFeedback(label: "real" | "fake" | "unsure") {
    setFeedbackBusy(true);
    try {
      await submitFeedback(report.job_id, label);
      setFeedbackSent(label);
    } finally {
      setFeedbackBusy(false);
    }
  }

  function handleDownloadJson() {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `verilens_report_${report.job_id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <RadialVerdictGauge verdict={report.verdict} />

      {/* Executive Forensic Explanation */}
      <div className="vl-card rounded-xl p-4">
        <h3 className="text-xs font-mono-tech uppercase tracking-wider text-zinc-400">
          Executive Forensic Reasoning
        </h3>
        <ul className="mt-3 space-y-2 text-xs leading-relaxed text-zinc-200">
          {report.verdict.explanation_bullets.map((bullet, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
              <span>{bullet}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Model Breakdown Bar Chart */}
      <div className="vl-card rounded-xl p-4">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-xs font-mono-tech uppercase tracking-wider text-zinc-400">
            Detector Ensemble Breakdown
            <HelpTip
              align="left"
              text="Each bar is one specialized check (0% = real, 100% = AI/edited). Green means real-leaning, amber mixed, red suspicious."
            />
          </h3>
          <span className="text-[11px] font-mono-tech text-zinc-500">
            {report.processing_time_ms}ms total
          </span>
        </div>

        <div className="mt-3 h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} layout="vertical" margin={{ left: 4, right: 16, top: 4, bottom: 4 }}>
              <XAxis type="number" domain={[0, 100]} tick={{ fill: "#a1a1aa", fontSize: 10 }} unit="%" />
              <YAxis
                type="category"
                dataKey="name"
                width={52}
                tick={{ fill: "#e4e4e7", fontSize: 11, fontFamily: "monospace" }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#111114",
                  border: "1px solid #27272a",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
                formatter={(val: unknown, _name: unknown, item: { payload?: (typeof chartData)[0] }) => [
                  `${val}% (wt ${item?.payload?.weightPct ?? 0}%)`,
                  item?.payload?.fullName ?? "Calibrated",
                ]}
              />
              <Bar dataKey="calibratedPct" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                {chartData.map((entry, idx) => (
                  <Cell
                    key={idx}
                    fill={
                      entry.status !== "success"
                        ? "#52525b"
                        : entry.calibratedPct >= 65
                        ? "#EF4444"
                        : entry.calibratedPct <= 30
                        ? "#10B981"
                        : "#F59E0B"
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-2 space-y-1.5 border-t border-zinc-800/80 pt-3">
          {report.model_results.map((m) => (
            <div key={m.model_id} className="flex items-center justify-between gap-2 text-[11px] font-mono-tech">
              <span className="truncate text-zinc-300" title={m.display_name}>
                [{m.slot}] {SLOT_FRIENDLY_LABELS[m.slot] ?? m.model_id}
              </span>
              <span className="shrink-0 text-zinc-400">
                {m.status === "success"
                  ? `${formatPct(m.calibrated_score)} · wt ${m.dynamic_weight.toFixed(2)}`
                  : m.status === "skipped"
                  ? "No face / skipped"
                  : m.status.toUpperCase()}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Provenance & Quality Drawer */}
      <div className="vl-card rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-zinc-900/50"
        >
          <span className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-zinc-300">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            File & Camera Check (Layer 0)
          </span>
          {drawerOpen ? <ChevronUp className="h-4 w-4 text-zinc-400" /> : <ChevronDown className="h-4 w-4 text-zinc-400" />}
        </button>

        {drawerOpen && (
          <div className="border-t border-zinc-800/80 px-4 py-3 space-y-2 text-[11px] font-mono-tech">
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">C2PA Status</span>
              <span className="text-zinc-100">{report.provenance.c2pa_status}</span>
            </div>
            {report.provenance.c2pa_signer && (
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">Signer</span>
                <span className="text-emerald-400 truncate max-w-[200px]">{report.provenance.c2pa_signer}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Resolution</span>
              <span className="text-zinc-100">
                {report.quality_profile.resolution[0]}×{report.quality_profile.resolution[1]}
                {report.quality_profile.is_low_resolution ? " (<256px LOW)" : ""}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Blur / Sharpness</span>
              <span className="text-zinc-100">
                {report.quality_profile.blur_score.toFixed(2)} (Lap {report.quality_profile.laplacian_variance})
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">Compression</span>
              <span className="text-zinc-100 uppercase">
                {report.quality_profile.compression_severity} (blk {report.quality_profile.jpeg_blockiness.toFixed(2)})
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-zinc-400">SHA-256</span>
              <span className="text-zinc-300 truncate max-w-[200px]" title={report.sha256}>
                {report.sha256.slice(0, 18)}…
              </span>
            </div>
            {report.provenance.phash && (
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">pHash</span>
                <span className="text-zinc-300">{report.provenance.phash}</span>
              </div>
            )}
            {Object.keys(report.provenance.ai_metadata_tags).length > 0 && (
              <div className="pt-1 border-t border-zinc-800/70">
                <span className="text-amber-400">AI Metadata Chunks:</span>
                {Object.entries(report.provenance.ai_metadata_tags).map(([k, v]) => (
                  <p key={k} className="mt-0.5 text-zinc-400 break-all">
                    {k}: {v.slice(0, 120)}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Exports & Ground-Truth Feedback */}
      <div className="vl-card rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <a
            href={`/api/v1/analyze/${encodeURIComponent(report.job_id)}/report.pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors"
          >
            <FileText className="h-3.5 w-3.5" />
            Export PDF
          </a>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
          >
            <FileJson className="h-3.5 w-3.5" />
            Export JSON
          </button>
        </div>

        <div className="border-t border-zinc-800/80 pt-3">
          <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-2">
            <span>Was this result right?</span>
            {feedbackSent && (
              <span className="flex items-center gap-1 text-emerald-400 font-mono-tech">
                <Check className="h-3 w-3" /> Saved ({feedbackSent})
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={feedbackBusy}
              onClick={() => handleFeedback("real")}
              className={`flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-xs transition-colors ${
                feedbackSent === "real"
                  ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                  : "border-zinc-800 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              <ThumbsUp className="h-3 w-3" /> Real
            </button>
            <button
              type="button"
              disabled={feedbackBusy}
              onClick={() => handleFeedback("fake")}
              className={`flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-xs transition-colors ${
                feedbackSent === "fake"
                  ? "border-red-500/50 bg-red-500/20 text-red-300"
                  : "border-zinc-800 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              <ThumbsDown className="h-3 w-3" /> Fake
            </button>
            <button
              type="button"
              disabled={feedbackBusy}
              onClick={() => handleFeedback("unsure")}
              className={`flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-xs transition-colors ${
                feedbackSent === "unsure"
                  ? "border-amber-500/50 bg-amber-500/20 text-amber-300"
                  : "border-zinc-800 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              <HelpCircle className="h-3 w-3" /> Unsure
            </button>
          </div>
        </div>
      </div>

      {/* Quick summary footer */}
      <div className="flex items-center justify-between px-1 text-[11px] font-mono-tech text-zinc-500">
        <span>MODE: {report.mode.toUpperCase()}</span>
        <span className="flex items-center gap-1">
          <Download className="h-3 w-3" /> {report.filename}
        </span>
      </div>
    </div>
  );
}
