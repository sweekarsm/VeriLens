"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileJson, Layers } from "lucide-react";
import { fetchHistory, startBatchAnalysis } from "@/lib/api";
import { VERDICT_META, formatPct } from "@/lib/formatters";
import type { AnalysisMode } from "@/lib/types";

export default function BatchQueuePage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<AnalysisMode>("fast");
  const [batchId, setBatchId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: batchHistory } = useQuery({
    queryKey: ["batch-history", batchId],
    queryFn: () => fetchHistory({ batch_id: batchId ?? undefined, page_size: 50 }),
    enabled: Boolean(batchId),
    refetchInterval: (q) => {
      const items = q.state.data?.items ?? [];
      const pending = items.some((i) => i.status === "queued" || i.status === "processing");
      return pending ? 1000 : false;
    },
  });

  async function handleFiles(files: FileList | null) {
    if (!files || !files.length) return;
    const list = Array.from(files).slice(0, 50);
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await startBatchAnalysis({ files: list, mode, enableTta: false });
      setBatchId(res.batch_id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Batch upload failed");
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const items = batchHistory?.items ?? [];
    const header = "job_id,filename,media_type,status,verdict_tier,fake_probability,uncertainty_margin,reliability_score\n";
    const rows = items
      .map(
        (i) =>
          `${i.job_id},"${i.filename}",${i.media_type},${i.status},${i.verdict_tier ?? ""},${i.fake_probability ?? ""},${i.uncertainty_margin ?? ""},${i.reliability_score ?? ""}`
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `verilens_batch_${batchId ?? "export"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportJson() {
    const items = batchHistory?.items ?? [];
    const blob = new Blob([JSON.stringify({ batch_id: batchId, items }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `verilens_batch_${batchId ?? "export"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Batch Forensic Queue</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Upload up to 50 images or video clips concurrently and export calibrated CSV/JSON audit summaries.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as AnalysisMode)}
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-mono-tech text-zinc-200"
          >
            <option value="fast">Fast Scan</option>
            <option value="deep">Deep Forensic</option>
          </select>

          {batchHistory?.items?.length ? (
            <>
              <button
                type="button"
                onClick={exportCsv}
                className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-300"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={exportJson}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-200"
              >
                <FileJson className="h-3.5 w-3.5" /> JSON
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="vl-card rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <p className="text-zinc-300">
          <span className="font-mono-tech text-emerald-400 mr-1.5">1.</span>
          Choose <strong>Fast Scan</strong> or <strong>Deep Scan</strong> at top right.
        </p>
        <p className="text-zinc-300">
          <span className="font-mono-tech text-emerald-400 mr-1.5">2.</span>
          Drop or pick up to <strong>50 photos or videos</strong> below.
        </p>
        <p className="text-zinc-300">
          <span className="font-mono-tech text-emerald-400 mr-1.5">3.</span>
          Watch live progress and export <strong>CSV or JSON</strong> results.
        </p>
      </div>

      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`vl-card rounded-2xl border-2 border-dashed p-10 text-center cursor-pointer transition-colors ${
          dragging
            ? "border-emerald-400 bg-emerald-500/10"
            : "border-zinc-700 hover:border-emerald-500/50"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/*,video/*"
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />
        <Layers className="mx-auto h-8 w-8 text-emerald-400" />
        <p className="mt-3 text-sm font-medium text-zinc-100">
          {busy ? "Enqueuing batch jobs..." : "Drag and drop up to 50 files here, or click to select"}
        </p>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            inputRef.current?.click();
          }}
          className="mt-3 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 transition-colors"
        >
          Choose files
        </button>
        <p className="mt-2 text-xs font-mono-tech text-zinc-500">
          Magic-byte validated · Asynchronous background execution
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
          {errorMsg}
        </div>
      )}

      {batchId && (
        <div className="vl-card rounded-xl overflow-hidden">
          <div className="border-b border-zinc-800 px-4 py-3 flex items-center justify-between text-xs font-mono-tech">
            <span className="text-emerald-400">BATCH ID: {batchId}</span>
            <span className="text-zinc-400">
              {(batchHistory?.items ?? []).filter((i) => i.status === "completed").length} /{" "}
              {batchHistory?.items.length ?? 0} COMPLETED
            </span>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 text-[11px] font-mono-tech uppercase text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">File</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Verdict</th>
                <th className="px-4 py-2.5">Fake Prob</th>
                <th className="px-4 py-2.5 text-right">Inspector</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {(batchHistory?.items ?? []).map((item) => {
                const vMeta = item.verdict_tier ? VERDICT_META[item.verdict_tier] : null;
                return (
                  <tr key={item.job_id}>
                    <td className="px-4 py-2.5 font-medium text-zinc-200">{item.filename}</td>
                    <td className="px-4 py-2.5 font-mono-tech uppercase text-zinc-400">{item.status}</td>
                    <td className="px-4 py-2.5 font-mono-tech">
                      {vMeta ? (
                        <span className={vMeta.textClass}>{item.verdict_tier}</span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono-tech text-zinc-200">
                      {formatPct(item.fake_probability)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Link
                        href={`/analysis/${encodeURIComponent(item.job_id)}`}
                        className="text-emerald-400 hover:underline font-mono-tech"
                      >
                        Inspect →
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
