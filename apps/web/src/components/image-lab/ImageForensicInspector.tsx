"use client";

import { useRef, useState } from "react";
import {
  Eye,
  Grid2x2,
  Info,
  Layers,
  Move,
  RotateCcw,
  ScanFace,
  SplitSquareHorizontal,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ForensicReport } from "@/lib/types";

type ViewTab = "original" | "heatmap" | "split" | "ela" | "fft";

const VIEW_GUIDE_TEXT: Record<ViewTab, string> = {
  original: "The original image as uploaded. Toggle 'Faces' above to inspect scores on detected faces.",
  heatmap: "Warmer colors (orange/red) mark regions where detectors spotted stronger AI or editing cues.",
  split: "Drag the green bar directly across the image (or use the slider below) to compare Heatmap (left) vs Original (right).",
  ela: "Error Level Analysis reveals compression differences. Bright glowing patches on a darker scene often suggest pasted or edited areas.",
  fft: "2D Frequency Spectrum (advanced). Bright repeating dots or geometric patterns far from the center can indicate AI upsampling.",
};

export function ImageForensicInspector({ report }: { report: ForensicReport }) {
  const [tab, setTab] = useState<ViewTab>("split");
  const [opacity, setOpacity] = useState(0.8);
  const [splitPct, setSplitPct] = useState(50);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });
  const [showFaces, setShowFaces] = useState(true);
  const splitBoxRef = useRef<HTMLDivElement | null>(null);

  const origUrl = report.visual_artifacts.original_url || report.visual_artifacts.thumbnail_url || "";
  const heatUrl = report.visual_artifacts.heatmap_url || origUrl;
  const elaUrl = report.visual_artifacts.ela_url || origUrl;
  const fftUrl = report.visual_artifacts.fft_url || origUrl;
  const [imgW, imgH] = report.quality_profile.resolution;

  const tabs: { id: ViewTab; label: string; icon: typeof Eye }[] = [
    { id: "original", label: "Original", icon: Eye },
    { id: "heatmap", label: "Heatmap", icon: Layers },
    { id: "split", label: "Split Compare", icon: SplitSquareHorizontal },
    { id: "ela", label: "ELA (Edits)", icon: Grid2x2 },
    { id: "fft", label: "2D FFT", icon: Grid2x2 },
  ];

  function updateSplitFromClientX(clientX: number) {
    const box = splitBoxRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    const pct = Math.round(Math.min(100, Math.max(0, ((clientX - box.left) / box.width) * 100)));
    setSplitPct(pct);
  }

  return (
    <div className="vl-card rounded-xl overflow-hidden flex flex-col" data-testid="image-inspector">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
        <div className="flex flex-wrap items-center gap-1">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFaces((v) => !v)}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-mono-tech transition-colors ${
              showFaces
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-zinc-700 text-zinc-400"
            }`}
          >
            <ScanFace className="h-3.5 w-3.5" />
            Faces ({report.face_boxes.length})
          </button>

          <div className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/70 px-1.5 py-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              aria-label="Zoom out"
              className="p-0.5 text-zinc-300 hover:text-white"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="w-11 text-center text-[11px] font-mono-tech text-zinc-300">
              {zoom.toFixed(2)}×
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
              aria-label="Zoom in"
              className="p-0.5 text-zinc-300 hover:text-white"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              title="Reset zoom & pan"
              className="p-0.5 text-zinc-400 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Contextual Reading Guide */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/70 bg-zinc-900/50 px-4 py-2 text-[11px] text-zinc-300">
        <span className="flex items-center gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          {VIEW_GUIDE_TEXT[tab]}
        </span>
        {(tab === "heatmap" || tab === "split") && (
          <span className="flex items-center gap-1.5 text-[10px] font-mono-tech text-zinc-400 shrink-0">
            <span>Low</span>
            <span
              className="inline-block h-2 w-14 rounded-full"
              style={{
                background: "linear-gradient(90deg, #3b82f6, #10b981, #f59e0b, #ef4444)",
              }}
            />
            <span>High</span>
          </span>
        )}
      </div>

      {/* Interactive Canvas */}
      <div
        className={`relative h-[500px] sm:h-[560px] w-full overflow-hidden bg-zinc-950 select-none flex items-center justify-center ${
          draggingSplit ? "cursor-ew-resize" : "cursor-grab active:cursor-grabbing"
        }`}
        onMouseDown={(e) => {
          if (draggingSplit) return;
          setDragging(true);
          setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
        }}
        onMouseMove={(e) => {
          if (draggingSplit) {
            updateSplitFromClientX(e.clientX);
            return;
          }
          if (!dragging) return;
          setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
        }}
        onMouseUp={() => {
          setDragging(false);
          setDraggingSplit(false);
        }}
        onMouseLeave={() => {
          setDragging(false);
          setDraggingSplit(false);
        }}
      >
        <div
          className="relative max-h-full max-w-full transition-transform duration-75"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          {tab === "original" && (
            <img src={origUrl} alt={report.filename} className="max-h-[520px] w-auto object-contain rounded" />
          )}

          {tab === "heatmap" && (
            <div className="relative">
              <img src={origUrl} alt={report.filename} className="max-h-[520px] w-auto object-contain rounded" />
              <img
                src={heatUrl}
                alt="Manipulation Heatmap"
                className="absolute inset-0 h-full w-full object-contain rounded pointer-events-none"
                style={{ opacity }}
              />
            </div>
          )}

          {tab === "ela" && (
            <div className="relative">
              <img src={origUrl} alt={report.filename} className="max-h-[520px] w-auto object-contain rounded" />
              <img
                src={elaUrl}
                alt="Error Level Analysis"
                className="absolute inset-0 h-full w-full object-contain rounded pointer-events-none"
                style={{ opacity }}
              />
            </div>
          )}

          {tab === "fft" && (
            <img src={fftUrl} alt="2D FFT Spectrum" className="max-h-[520px] w-auto object-contain rounded" />
          )}

          {tab === "split" && (
            <div ref={splitBoxRef} className="relative overflow-hidden rounded">
              <img src={origUrl} alt="Original" className="max-h-[520px] w-auto object-contain block pointer-events-none" />
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none"
                style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
              >
                <img
                  src={heatUrl}
                  alt="Heatmap Split"
                  className="h-full w-full object-contain block"
                  style={{ opacity }}
                />
              </div>
              {/* Labels for Left / Right halves */}
              <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/65 px-2 py-0.5 text-[10px] font-mono-tech text-emerald-300">
                HEATMAP
              </span>
              <span className="pointer-events-none absolute right-2 top-2 rounded bg-black/65 px-2 py-0.5 text-[10px] font-mono-tech text-zinc-200">
                ORIGINAL
              </span>
              {/* Directly draggable divider handle */}
              <div
                role="slider"
                aria-label="Drag split comparison divider"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={splitPct}
                tabIndex={0}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setDraggingSplit(true);
                  updateSplitFromClientX(e.clientX);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") setSplitPct((v) => Math.max(0, v - 5));
                  if (e.key === "ArrowRight") setSplitPct((v) => Math.min(100, v + 5));
                }}
                className="absolute top-0 bottom-0 -ml-2.5 w-5 cursor-ew-resize flex items-center justify-center group"
                style={{ left: `${splitPct}%` }}
              >
                <div className="h-full w-0.5 bg-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.9)]" />
                <span className="absolute flex h-7 w-7 items-center justify-center rounded-full border border-emerald-400 bg-zinc-950/90 text-emerald-300 shadow-lg text-[10px] font-mono-tech group-hover:scale-110 transition-transform">
                  ⇄
                </span>
              </div>
            </div>
          )}

          {/* Face Bounding Boxes Overlay */}
          {showFaces && tab !== "fft" && imgW > 0 && imgH > 0 && (
            <div className="absolute inset-0 pointer-events-none">
              {report.face_boxes.map((face) => {
                const [fx, fy, fw, fh] = face.bbox;
                const isFake = face.fake_prob >= 0.65;
                return (
                  <div
                    key={face.track_id}
                    className={`absolute border-2 rounded-sm ${
                      isFake ? "border-red-500" : "border-emerald-400"
                    }`}
                    style={{
                      left: `${(fx / imgW) * 100}%`,
                      top: `${(fy / imgH) * 100}%`,
                      width: `${(fw / imgW) * 100}%`,
                      height: `${(fh / imgH) * 100}%`,
                    }}
                  >
                    <span
                      className={`absolute -top-5 left-0 rounded px-1 py-0.5 text-[10px] font-mono-tech font-semibold whitespace-nowrap ${
                        isFake ? "bg-red-500 text-white" : "bg-emerald-500 text-zinc-950"
                      }`}
                    >
                      {face.track_id} {(face.fake_prob * 100).toFixed(0)}%
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Controls: Opacity & Split Divider */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-800 px-4 py-3 text-xs font-mono-tech">
        <div className="flex items-center gap-3">
          <span className="text-zinc-400">OVERLAY OPACITY</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="w-28 accent-emerald-400"
          />
          <span className="text-zinc-200 w-10">{Math.round(opacity * 100)}%</span>
        </div>

        {tab === "split" && (
          <div className="flex items-center gap-3">
            <span className="text-zinc-400">SPLIT POSITION</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={splitPct}
              onChange={(e) => setSplitPct(Number(e.target.value))}
              className="w-32 accent-emerald-400"
            />
            <span className="text-zinc-200 w-10">{splitPct}%</span>
          </div>
        )}

        <div className="flex items-center gap-1.5 text-zinc-500">
          <Move className="h-3.5 w-3.5" />
          <span>Drag to pan · {imgW}×{imgH}</span>
        </div>
      </div>
    </div>
  );
}
