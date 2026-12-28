"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, Check, Cpu, Info, Sliders } from "lucide-react";
import { HelpTip } from "@/components/ui/HelpTip";
import { fetchModels, patchModelSettings } from "@/lib/api";

export default function ModelObservatoryPage() {
  const queryClient = useQueryClient();
  const [savedToast, setSavedToast] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["models"],
    queryFn: fetchModels,
  });

  const mutation = useMutation({
    mutationFn: patchModelSettings,
    onSuccess: (updated) => {
      queryClient.setQueryData(["models"], updated);
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 1800);
    },
  });

  const chartData = (data?.models ?? []).map((m) => ({
    slot: m.slot,
    auroc: Number(((m.calibration_metrics.auroc ?? 0) * 100).toFixed(1)),
    ece: Number(((m.calibration_metrics.ece ?? 0) * 100).toFixed(2)),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Model Observatory & Calibration Console</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Monitor detector health, VRAM footprint, per-model ECE/AUROC metrics, toggle models live, and switch fusion strategies.
          </p>
        </div>

        {/* Fusion Mode Switcher */}
        <div className="flex items-center gap-2">
          {savedToast && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-mono-tech text-emerald-300">
              <Check className="h-3 w-3" /> Saved
            </span>
          )}
          <div className="vl-card flex items-center gap-3 rounded-xl px-4 py-2.5">
            <Sliders className="h-4 w-4 text-emerald-400" />
            <span className="flex items-center gap-1 text-xs font-mono-tech text-zinc-400">
              FUSION:
              <HelpTip text="How detector scores are combined. Quality-Aware Log-Odds automatically reduces weight on noisy detectors when photos are compressed." />
            </span>
            <select
              value={data?.fusion_mode ?? "quality_aware_log_odds"}
              onChange={(e) => mutation.mutate({ fusion_mode: e.target.value })}
              className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-mono-tech text-zinc-100"
            >
              <option value="quality_aware_log_odds">Quality-Aware Log-Odds</option>
              <option value="stacking_meta_learner">Stacking Meta-Learner (Fallback Ready)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Beginner Reassurance Note */}
      <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/50 px-4 py-2.5 text-xs text-zinc-300">
        <Info className="h-4 w-4 shrink-0 text-emerald-400" />
        <span>
          <strong>Recommended defaults are already active.</strong> You only need this advanced page if you want to turn specific detectors on/off or experiment with weighting.
        </span>
      </div>

      {/* Per-Model Calibration Chart */}
      <div className="vl-card rounded-xl p-4">
        <h2 className="text-xs font-mono-tech uppercase tracking-wider text-zinc-400 mb-3">
          Calibration Benchmark · AUROC (%) Across Registered Slots
        </h2>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <XAxis dataKey="slot" tick={{ fill: "#e4e4e7", fontSize: 11, fontFamily: "monospace" }} />
              <YAxis domain={[75, 100]} tick={{ fill: "#a1a1aa", fontSize: 10 }} unit="%" />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--vl-surface-elevated)",
                  border: "1px solid var(--vl-border)",
                  borderRadius: "8px",
                  fontSize: "12px",
                  color: "var(--vl-text)",
                }}
              />
              <Bar dataKey="auroc" name="AUROC %" fill="#10B981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Model Cards */}
      {isLoading ? (
        <div className="vl-card rounded-xl p-8 text-center text-xs text-zinc-500">
          Loading detector observatory...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {(data?.models ?? []).map((m) => (
            <div key={m.id} className="vl-card rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-mono-tech text-emerald-400">
                      {m.slot}
                    </span>
                    <span className="text-[11px] font-mono-tech uppercase text-zinc-400">
                      {m.modality}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono-tech text-zinc-400">
                      <Activity
                        className={`h-3 w-3 ${m.healthy ? "text-emerald-400" : "text-red-400"}`}
                      />
                      {m.healthy ? "HEALTHY" : "DEGRADED"}
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-zinc-100">{m.display_name}</h3>
                  <p className="text-[11px] font-mono-tech text-zinc-500">{m.repo_id}</p>
                </div>

                <label className="flex items-center gap-2 text-xs font-mono-tech cursor-pointer">
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    onChange={(e) =>
                      mutation.mutate({ model_id: m.id, enabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-emerald-400"
                  />
                  <span className={m.enabled ? "text-emerald-400" : "text-zinc-500"}>
                    {m.enabled ? "ACTIVE" : "DISABLED"}
                  </span>
                </label>
              </div>

              <p className="text-xs text-zinc-400 leading-relaxed">{m.specialty}</p>

              {/* Telemetry & Calibration Metrics Grid */}
              <div className="grid grid-cols-4 gap-2 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 text-[11px] font-mono-tech">
                <div>
                  <span className="flex items-center gap-1 text-zinc-500">
                    ECE
                    <HelpTip align="left" text="Expected Calibration Error — lower is better (0.00 means perfect probability accuracy)." />
                  </span>
                  <span className="text-zinc-100">{(m.calibration_metrics.ece ?? 0).toFixed(3)}</span>
                </div>
                <div>
                  <span className="flex items-center gap-1 text-zinc-500">
                    AUROC
                    <HelpTip text="Detection ranking accuracy — higher is better (100% is perfect)." />
                  </span>
                  <span className="text-emerald-400">
                    {((m.calibration_metrics.auroc ?? 0) * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="flex items-center gap-1 text-zinc-500">
                    TEMP (T)
                    <HelpTip text="Temperature scaling factor used to prevent overconfident 0% or 100% scores." />
                  </span>
                  <span className="text-zinc-100">{m.temperature.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-zinc-500 block">VRAM / LAT</span>
                  <span className="text-zinc-100">
                    {m.vram_mb}MB · {m.avg_latency_ms}ms
                  </span>
                </div>
              </div>

              {/* Threshold & Base Weight Sliders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 text-xs font-mono-tech">
                <div>
                  <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                    <span>Decision Threshold</span>
                    <span className="text-zinc-200">{m.threshold.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.9}
                    step={0.05}
                    value={m.threshold}
                    onChange={(e) =>
                      mutation.mutate({ model_id: m.id, threshold: Number(e.target.value) })
                    }
                    className="w-full accent-emerald-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                    <span>Base Ensemble Weight</span>
                    <span className="text-zinc-200">{m.base_weight.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={0.8}
                    step={0.02}
                    value={m.base_weight}
                    onChange={(e) =>
                      mutation.mutate({ model_id: m.id, base_weight: Number(e.target.value) })
                    }
                    className="w-full accent-emerald-400"
                  />
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] font-mono-tech text-zinc-500">
                <Cpu className="h-3.5 w-3.5" />
                <span>{m.loaded ? "Weights/Runtime Ready" : "Lazy-Load Ready"}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
