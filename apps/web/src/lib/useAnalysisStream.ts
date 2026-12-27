"use client";

import { useEffect, useState } from "react";

export interface StreamProgressState {
  provenanceDone: boolean;
  modelsCompleted: string[];
  heatmapReady: boolean;
  completed: boolean;
  error: string | null;
  lastMessage: string;
}

const INITIAL_STATE: StreamProgressState = {
  provenanceDone: false,
  modelsCompleted: [],
  heatmapReady: false,
  completed: false,
  error: null,
  lastMessage: "Initializing forensic pipeline...",
};

export function useAnalysisStream(jobId: string | null, onComplete?: (jobId: string) => void) {
  const [state, setState] = useState<StreamProgressState>(INITIAL_STATE);

  useEffect(() => {
    if (!jobId) {
      setState(INITIAL_STATE);
      return;
    }

    let finished = false;
    setState({ ...INITIAL_STATE, lastMessage: `Connected to telemetry stream (${jobId})` });
    const source = new EventSource(`/api/v1/analyze/${encodeURIComponent(jobId)}/stream`);

    const markComplete = () => {
      if (finished) return;
      finished = true;
      setState((prev) => ({
        ...prev,
        provenanceDone: true,
        heatmapReady: true,
        completed: true,
        lastMessage: "Calibration & 5-tier verdict finalized",
      }));
      source.close();
      onComplete?.(jobId);
    };

    source.addEventListener("provenance_done", (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data);
        setState((prev) => ({
          ...prev,
          provenanceDone: true,
          lastMessage: `Layer 0 complete · ${data.c2pa_status} · ${data.resolution?.[0] ?? "?"}×${data.resolution?.[1] ?? "?"}`,
        }));
      } catch {
        setState((prev) => ({ ...prev, provenanceDone: true }));
      }
    });

    source.addEventListener("model_progress", (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data);
        const label = data.model_id || "detector";
        setState((prev) => ({
          ...prev,
          modelsCompleted: prev.modelsCompleted.includes(label)
            ? prev.modelsCompleted
            : [...prev.modelsCompleted, label],
          lastMessage: `Detector ${label} (${data.status}) · ${data.latency_ms ?? 0}ms`,
        }));
      } catch {
        // ignore parse errors
      }
    });

    source.addEventListener("heatmap_ready", () => {
      setState((prev) => ({
        ...prev,
        heatmapReady: true,
        lastMessage: "Visual explainability artifacts (Heatmap, ELA, 2D FFT) generated",
      }));
    });

    source.addEventListener("complete", () => {
      markComplete();
    });

    source.addEventListener("error", (evt) => {
      const msgEvt = evt as MessageEvent;
      if (msgEvt.data) {
        try {
          const data = JSON.parse(msgEvt.data);
          finished = true;
          setState((prev) => ({ ...prev, error: data.error || "Pipeline error" }));
        } catch {
          // ignore proxy disconnect; fallback poll checks final report
        }
      }
      source.close();
    });

    // Resilience fallback: if an HTTP proxy buffers/closes SSE, poll report status cleanly
    const pollTimer = window.setInterval(async () => {
      if (finished) return;
      try {
        const res = await fetch(`/api/v1/analyze/${encodeURIComponent(jobId)}`, { cache: "no-store" });
        if (res.status === 200) {
          const data = await res.json();
          if (data && "verdict" in data) {
            markComplete();
          }
        }
      } catch {
        // transient network error ignored
      }
    }, 800);

    return () => {
      finished = true;
      window.clearInterval(pollTimer);
      source.close();
    };
  }, [jobId, onComplete]);

  return state;
}
