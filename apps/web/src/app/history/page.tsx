"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, ExternalLink, Search, X } from "lucide-react";
import { fetchHistory, fetchReport } from "@/lib/api";
import { VERDICT_META, formatPct, formatTimestamp } from "@/lib/formatters";
import type { ForensicReport } from "@/lib/types";

export default function HistoryPage() {
  const [search, setSearch] = useState("");
  const [verdictFilter, setVerdictFilter] = useState("");
  const [mediaFilter, setMediaFilter] = useState("");
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ["history", verdictFilter, mediaFilter, search],
    queryFn: () =>
      fetchHistory({
        verdict: verdictFilter || undefined,
        media_type: mediaFilter || undefined,
        q: search || undefined,
        page_size: 50,
      }),
  });

  const { data: compareA } = useQuery({
    queryKey: ["report", compareIds[0]],
    queryFn: () => fetchReport(compareIds[0]) as Promise<ForensicReport>,
    enabled: Boolean(compareIds[0]),
  });

  const { data: compareB } = useQuery({
    queryKey: ["report", compareIds[1]],
    queryFn: () => fetchReport(compareIds[1]) as Promise<ForensicReport>,
    enabled: Boolean(compareIds[1]),
  });

  function toggleCompare(jobId: string) {
    setCompareIds((prev) => {
      if (prev.includes(jobId)) return prev.filter((id) => id !== jobId);
      if (prev.length >= 2) return [prev[1], jobId];
      return [...prev, jobId];
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Case History & Side-by-Side Comparison</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Search past analyses, filter by verdict tier or modality, and select any two cases to compare side-by-side.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline text-xs text-zinc-400">
            Tip: Check any 2 boxes to compare results side-by-side
          </span>
          <Link
            href="/batch"
            className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
          >
            Scan Multiple Files
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="vl-card rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            placeholder="Search filename or job ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <select
          value={verdictFilter}
          onChange={(e) => setVerdictFilter(e.target.value)}
          className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 font-mono-tech"
        >
          <option value="">All Verdicts</option>
          <option value="VERIFIED_AUTHENTIC">VERIFIED_AUTHENTIC</option>
          <option value="LIKELY_REAL">LIKELY_REAL</option>
          <option value="INCONCLUSIVE">INCONCLUSIVE</option>
          <option value="LIKELY_MANIPULATED">LIKELY_MANIPULATED</option>
          <option value="HIGH_CONFIDENCE_FAKE">HIGH_CONFIDENCE_FAKE</option>
        </select>

        <select
          value={mediaFilter}
          onChange={(e) => setMediaFilter(e.target.value)}
          className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 font-mono-tech"
        >
          <option value="">All Modalities</option>
          <option value="image">Image</option>
          <option value="video">Video</option>
        </select>
      </div>

      {/* Side-by-Side Comparison View */}
      {compareIds.length > 0 && (
        <div className="vl-card rounded-xl p-4 space-y-3" data-testid="comparison-panel">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-mono-tech uppercase text-emerald-400">
              <ArrowRightLeft className="h-4 w-4" />
              Side-by-Side Comparison ({compareIds.length}/2 selected)
            </span>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-100"
            >
              <X className="h-3.5 w-3.5" /> Clear
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[compareA, compareB].map((rep, i) => (
              <div key={i} className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
                {!rep || !("verdict" in rep) ? (
                  <p className="text-xs text-zinc-500">Select another case from the table below to compare.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-zinc-100">{rep.filename}</span>
                      <span className="font-mono-tech text-zinc-400">{rep.job_id}</span>
                    </div>
                    {rep.visual_artifacts.thumbnail_url && (
                      <img
                        src={rep.visual_artifacts.thumbnail_url}
                        alt={rep.filename}
                        className="h-32 w-full object-contain rounded bg-zinc-950"
                      />
                    )}
                    <div className="grid grid-cols-3 gap-2 font-mono-tech text-[11px]">
                      <div>
                        <span className="text-zinc-500 block">TIER</span>
                        <span className="text-zinc-100">{rep.verdict.tier}</span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block">FAKE PROB</span>
                        <span className="text-zinc-100">
                          {formatPct(rep.verdict.fake_probability)} ± {(rep.verdict.uncertainty_margin * 100).toFixed(1)}%
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-500 block">RELIABILITY</span>
                        <span className="text-zinc-100">{formatPct(rep.verdict.reliability_score, 0)}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Case Table */}
      <div className="vl-card rounded-xl overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-800 text-[11px] font-mono-tech uppercase text-zinc-400">
            <tr>
              <th className="px-4 py-3">Compare</th>
              <th className="px-4 py-3">Case</th>
              <th className="px-4 py-3">Modality</th>
              <th className="px-4 py-3">Verdict</th>
              <th className="px-4 py-3">Fake Prob (±δ)</th>
              <th className="px-4 py-3">Reliability</th>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3 text-right">Inspect</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {isLoading ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                  Loading case history...
                </td>
              </tr>
            ) : !data?.items.length ? (
              <tr>
                <td colSpan={8} className="px-4 py-12 text-center">
                  <p className="text-sm font-medium text-zinc-200">No checks found yet</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Try clearing filters or run your first image/video check from the main page.
                  </p>
                  <Link
                    href="/"
                    className="mt-4 inline-flex rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                  >
                    Check Media
                  </Link>
                </td>
              </tr>
            ) : (
              data.items.map((item) => {
                const vMeta = item.verdict_tier ? VERDICT_META[item.verdict_tier] : null;
                const checked = compareIds.includes(item.job_id);
                return (
                  <tr key={item.job_id} className="hover:bg-zinc-900/40">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCompare(item.job_id)}
                        aria-label={`Compare ${item.job_id}`}
                        className="accent-emerald-400"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {item.thumbnail_url && (
                          <img
                            src={item.thumbnail_url}
                            alt=""
                            className="h-9 w-9 rounded object-cover border border-zinc-800"
                          />
                        )}
                        <div>
                          <p className="font-medium text-zinc-100">{item.filename}</p>
                          <p className="font-mono-tech text-[11px] text-zinc-500">{item.job_id}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono-tech uppercase text-zinc-300">
                      {item.media_type}
                    </td>
                    <td className="px-4 py-3">
                      {vMeta ? (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-mono-tech ${vMeta.bgClass} ${vMeta.textClass} ${vMeta.borderClass}`}
                        >
                          {item.verdict_tier}
                        </span>
                      ) : (
                        <span className="font-mono-tech text-zinc-400">{item.status}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono-tech text-zinc-200">
                      {item.fake_probability !== null
                        ? `${formatPct(item.fake_probability)} ± ${((item.uncertainty_margin ?? 0) * 100).toFixed(1)}%`
                        : "—"}
                    </td>
                    <td className="px-4 py-3 font-mono-tech text-zinc-300">
                      {formatPct(item.reliability_score, 0)}
                    </td>
                    <td className="px-4 py-3 font-mono-tech text-zinc-400">
                      {formatTimestamp(item.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/analysis/${encodeURIComponent(item.job_id)}`}
                        className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        Open <ExternalLink className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
