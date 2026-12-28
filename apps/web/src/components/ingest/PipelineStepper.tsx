"use client";

import { motion } from "framer-motion";
import { CheckCircle2, Cpu, FileCheck2, Flame, Loader2, ShieldAlert } from "lucide-react";
import type { StreamProgressState } from "@/lib/useAnalysisStream";

export function PipelineStepper({
  jobId,
  stream,
}: {
  jobId: string;
  stream: StreamProgressState;
}) {
  const steps = [
    {
      id: "layer0",
      title: "Layer 0 · C2PA & Quality",
      done: stream.provenanceDone || stream.completed,
      active: !stream.provenanceDone && !stream.completed,
      icon: FileCheck2,
    },
    {
      id: "models",
      title: "Layer 1/2 · Ensemble Inference",
      done: stream.heatmapReady || stream.completed,
      active: stream.provenanceDone && !stream.heatmapReady && !stream.completed,
      icon: Cpu,
      detail: stream.modelsCompleted.length > 0 ? `${stream.modelsCompleted.length} detectors` : undefined,
    },
    {
      id: "artifacts",
      title: "Visual Forensics · ELA / FFT",
      done: stream.heatmapReady || stream.completed,
      active: stream.modelsCompleted.length > 0 && !stream.heatmapReady && !stream.completed,
      icon: Flame,
    },
    {
      id: "verdict",
      title: "Layer 3 · Calibration & Verdict",
      done: stream.completed,
      active: stream.heatmapReady && !stream.completed,
      icon: CheckCircle2,
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="vl-card cp-corners rounded-lg p-5"
      data-testid="pipeline-stepper"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-zinc-800/80">
        <div>
          <p className="text-xs font-mono-tech uppercase tracking-wider text-zinc-400">
            Live SSE Pipeline Telemetry
          </p>
          <p className="mt-0.5 text-sm font-medium text-zinc-100">{stream.lastMessage}</p>
        </div>
        <span className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-mono-tech text-emerald-400">
          {jobId}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <div
              key={step.id}
              className={`rounded-lg border p-3 transition-colors ${
                step.done
                  ? "border-emerald-500/40 bg-emerald-500/10"
                  : step.active
                  ? "border-amber-500/40 bg-amber-500/10"
                  : "border-zinc-800 bg-zinc-900/40"
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon
                  className={`h-4 w-4 ${
                    step.done ? "text-emerald-400" : step.active ? "text-amber-400" : "text-zinc-500"
                  }`}
                />
                {step.active ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                ) : step.done ? (
                  <span className="text-[10px] font-mono-tech text-emerald-400">DONE</span>
                ) : (
                  <span className="text-[10px] font-mono-tech text-zinc-500">WAIT</span>
                )}
              </div>
              <p className="mt-2 text-xs font-medium text-zinc-200">{step.title}</p>
              {step.detail && (
                <p className="mt-0.5 text-[11px] font-mono-tech text-zinc-400">{step.detail}</p>
              )}
            </div>
          );
        })}
      </div>

      {stream.error && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{stream.error}</span>
        </div>
      )}
    </motion.div>
  );
}
