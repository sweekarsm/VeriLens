"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Pause, Play, SkipBack, SkipForward, Users } from "lucide-react";
import { HelpTip } from "@/components/ui/HelpTip";
import type { ForensicReport, FrameTelemetry } from "@/lib/types";

export function VideoForensicStudio({ report }: { report: ForensicReport }) {
  const telemetry = report.video_telemetry;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);

  const fps = telemetry?.fps && telemetry.fps > 0 ? telemetry.fps : 24;
  const timeline = useMemo(() => telemetry?.timeline ?? [], [telemetry?.timeline]);

  const findClosestSample = useCallback(
    (timeSec: number): FrameTelemetry | null => {
      if (!timeline.length) return null;
      let best = timeline[0];
      let bestDist = Math.abs(timeline[0].timestamp_sec - timeSec);
      for (const item of timeline) {
        const dist = Math.abs(item.timestamp_sec - timeSec);
        if (dist < bestDist) {
          best = item;
          bestDist = dist;
        }
      }
      return best;
    },
    [timeline]
  );

  // Synchronized <canvas> overlay rendering live color-coded face bounding boxes & track IDs
  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = video.videoWidth || report.quality_profile.resolution[0] || 640;
    const h = video.videoHeight || report.quality_profile.resolution[1] || 360;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const sample = findClosestSample(currentTime);
    if (!sample) return;

    for (const face of sample.faces) {
      if (selectedTrackId && face.track_id !== selectedTrackId) continue;
      const [fx, fy, fw, fh] = face.bbox;
      const isFake = face.fake_prob >= 0.65;
      const color = isFake ? "#EF4444" : face.fake_prob <= 0.3 ? "#10B981" : "#F59E0B";

      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, Math.round(w / 220));
      ctx.strokeRect(fx, fy, fw, fh);

      const label = `${face.track_id} ${(face.fake_prob * 100).toFixed(0)}%`;
      ctx.font = "600 12px monospace";
      const textWidth = ctx.measureText(label).width;
      ctx.fillStyle = color;
      ctx.fillRect(fx, Math.max(0, fy - 18), textWidth + 10, 18);
      ctx.fillStyle = "#09090B";
      ctx.fillText(label, fx + 5, Math.max(13, fy - 5));
    }
  }, [currentTime, selectedTrackId, findClosestSample, report.quality_profile.resolution]);

  function seekTo(timeSec: number) {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.max(0, timeSec);
    setCurrentTime(video.currentTime);
  }

  function stepFrame(delta: number) {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    setPlaying(false);
    seekTo(video.currentTime + delta / fps);
  }

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play();
      setPlaying(true);
    } else {
      video.pause();
      setPlaying(false);
    }
  }

  const chartData = timeline.map((pt) => {
    const maxFace = pt.faces.length ? Math.max(...pt.faces.map((f) => f.fake_prob)) : null;
    return {
      ts: pt.timestamp_sec,
      frame: pt.frame_idx,
      fullFramePct: Number((pt.full_frame_fake_prob * 100).toFixed(1)),
      facePeakPct: maxFace !== null ? Number((maxFace * 100).toFixed(1)) : null,
      jitter: pt.optical_flow_jitter,
    };
  });

  const activeSample = findClosestSample(currentTime);

  return (
    <div className="space-y-4" data-testid="video-studio">
      {/* Custom HTML5 Video Player + Synchronized Canvas Overlay */}
      <div className="vl-card rounded-xl overflow-hidden">
        <div className="relative bg-black flex items-center justify-center">
          <div className="relative inline-block max-h-[440px]">
            <video
              ref={videoRef}
              src={report.visual_artifacts.original_url || ""}
              poster={report.visual_artifacts.thumbnail_url || undefined}
              className="max-h-[440px] w-auto block"
              onTimeUpdate={(e) => setCurrentTime((e.target as HTMLVideoElement).currentTime)}
              onEnded={() => setPlaying(false)}
              playsInline
            />
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
          </div>
        </div>

        {/* Playback & Frame-Stepping Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 px-4 py-3 text-xs font-mono-tech">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => stepFrame(-1)}
              title="Step -1 frame"
              className="flex items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-zinc-200 hover:bg-zinc-800"
            >
              <SkipBack className="h-3.5 w-3.5" /> -1f
            </button>
            <button
              type="button"
              onClick={togglePlay}
              className="flex items-center gap-1.5 rounded bg-emerald-500/20 border border-emerald-500/40 px-3 py-1 text-emerald-300 hover:bg-emerald-500/30"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? "Pause" : "Play"}
            </button>
            <button
              type="button"
              onClick={() => stepFrame(1)}
              title="Step +1 frame"
              className="flex items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-zinc-200 hover:bg-zinc-800"
            >
              +1f <SkipForward className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-4 text-zinc-300">
            <span>
              TIME: {currentTime.toFixed(2)}s / {(telemetry?.duration_sec ?? 0).toFixed(2)}s
            </span>
            <span>FRAME: #{activeSample?.frame_idx ?? 0}</span>
            <span className="flex items-center gap-1 text-emerald-400">
              COHERENCE: {((telemetry?.temporal_consistency_score ?? 1) * 100).toFixed(0)}%
              <HelpTip
                align="right"
                text="How smoothly frames move naturally. Low % signals flicker, jitter, or warping between frames."
              />
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Temporal Anomaly Timeline */}
      <div className="vl-card rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-xs font-mono-tech uppercase tracking-wider text-zinc-400">
              Temporal Anomaly Timeline (Click any point to jump)
            </h3>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Blue = full-frame AI score · Red = most suspicious face · Dashed line = 65% warning threshold
            </p>
          </div>
          <span className="text-[11px] font-mono-tech text-zinc-500">
            {telemetry?.sampled_frames ?? 0} frames · {fps.toFixed(1)} fps
          </span>
        </div>

        <div className="h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              onClick={(state) => {
                const payload = state?.activePayload?.[0]?.payload;
                if (payload && typeof payload.ts === "number") {
                  seekTo(payload.ts);
                }
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
              <XAxis
                dataKey="ts"
                tick={{ fill: "#a1a1aa", fontSize: 10 }}
                tickFormatter={(v) => `${Number(v).toFixed(1)}s`}
              />
              <YAxis domain={[0, 100]} tick={{ fill: "#a1a1aa", fontSize: 10 }} unit="%" />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--vl-surface-elevated)",
                  border: "1.5px solid var(--vl-border)",
                  borderRadius: "6px",
                  fontSize: "12px",
                  color: "var(--vl-text)",
                }}
              />
              <ReferenceLine y={65} stroke="#F59E0B" strokeDasharray="4 4" />
              <Area
                type="monotone"
                dataKey="fullFramePct"
                name="Full-Frame GenAI"
                stroke="#38BDF8"
                fill="#38BDF8"
                fillOpacity={0.18}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="facePeakPct"
                name="Face Track Peak"
                stroke="#EF4444"
                fill="#EF4444"
                fillOpacity={0.22}
                strokeWidth={2}
                connectNulls
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Clickable Multi-Face Identity Strip */}
      <div className="vl-card rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-zinc-400">
              <Users className="h-3.5 w-3.5 text-emerald-400" />
              Detected Faces ({telemetry?.face_tracks.length ?? 0} Track{telemetry?.face_tracks.length === 1 ? "" : "s"})
            </h3>
            {telemetry?.face_tracks.length ? (
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Click a face card to highlight that person and jump straight to their highest-risk frame.
              </p>
            ) : null}
          </div>
          {selectedTrackId && (
            <button
              type="button"
              onClick={() => setSelectedTrackId(null)}
              className="text-[11px] font-mono-tech text-emerald-400 hover:underline"
            >
              Show All Tracks
            </button>
          )}
        </div>

        {!telemetry?.face_tracks.length ? (
          <p className="text-xs text-zinc-500">
            No persistent facial tracklets detected; Track B full-frame & temporal coherence engine used exclusively.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {telemetry.face_tracks.map((track) => {
              const selected = selectedTrackId === track.track_id;
              const isFake = track.peak_fake_prob >= 0.65;
              return (
                <button
                  key={track.track_id}
                  type="button"
                  onClick={() => {
                    setSelectedTrackId(selected ? null : track.track_id);
                    // Seek to the frame where this face peaks
                    const peakPt = timeline.reduce<FrameTelemetry | null>((best, cur) => {
                      const curFace = cur.faces.find((f) => f.track_id === track.track_id);
                      if (!curFace) return best;
                      const bestFace = best?.faces.find((f) => f.track_id === track.track_id);
                      if (!bestFace || curFace.fake_prob > bestFace.fake_prob) return cur;
                      return best;
                    }, null);
                    if (peakPt) seekTo(peakPt.timestamp_sec);
                  }}
                  className={`flex items-center gap-3 rounded-lg border p-2.5 text-left transition-colors ${
                    selected
                      ? "border-emerald-400 bg-emerald-500/10"
                      : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                  }`}
                >
                  {track.thumbnail_url && (
                    <img
                      src={track.thumbnail_url}
                      alt={track.track_id}
                      className="h-11 w-11 rounded object-cover border border-zinc-700"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-mono-tech font-semibold text-zinc-100">
                      {track.track_id}
                    </p>
                    <p
                      className={`text-xs font-mono-tech ${
                        isFake ? "text-red-400" : "text-emerald-400"
                      }`}
                    >
                      Peak {(track.peak_fake_prob * 100).toFixed(1)}%
                    </p>
                    <p className="text-[10px] font-mono-tech text-zinc-500">
                      {track.frames_present} frames
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
