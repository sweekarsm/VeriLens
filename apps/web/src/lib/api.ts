import type {
  AnalysisMode,
  AnalyzeResponse,
  BatchResponse,
  DemoItem,
  ForensicReport,
  HistoryResponse,
  ModelsResponse,
} from "./types";

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") return body.detail;
    if (typeof body?.error === "string") return body.error;
  } catch {
    // ignore JSON error
  }
  return `Request failed with status ${res.status}`;
}

export async function fetchHealth(): Promise<{ status: string; compute_profile: string; loaded_models: number }> {
  const res = await fetch("/health", { cache: "no-store" });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json();
}

export async function fetchDemos(): Promise<DemoItem[]> {
  const res = await fetch("/api/v1/demos", { cache: "no-store" });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json();
}

export async function startAnalysis(params: {
  file?: File;
  url?: string;
  demoId?: string;
  mode: AnalysisMode;
  enableTta: boolean;
}): Promise<AnalyzeResponse> {
  const form = new FormData();
  if (params.file) form.append("file", params.file);
  if (params.url) form.append("url", params.url);
  if (params.demoId) form.append("demo_id", params.demoId);
  form.append("mode", params.mode);
  form.append("enable_tta", String(params.enableTta));

  const res = await fetch("/api/v1/analyze", {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json();
}

export async function startBatchAnalysis(params: {
  files: File[];
  mode: AnalysisMode;
  enableTta: boolean;
}): Promise<BatchResponse> {
  const form = new FormData();
  for (const f of params.files) {
    form.append("files", f);
  }
  form.append("mode", params.mode);
  form.append("enable_tta", String(params.enableTta));

  const res = await fetch("/api/v1/analyze/batch", {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json();
}

export async function fetchReport(jobId: string): Promise<ForensicReport | { job_id: string; status: string }> {
  const res = await fetch(`/api/v1/analyze/${encodeURIComponent(jobId)}`, { cache: "no-store" });
  if (res.status === 202) {
    return res.json();
  }
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json();
}

export async function submitFeedback(jobId: string, label: "real" | "fake" | "unsure", notes?: string) {
  const res = await fetch(`/api/v1/analyze/${encodeURIComponent(jobId)}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label, notes }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json();
}

export async function fetchHistory(params?: {
  verdict?: string;
  media_type?: string;
  q?: string;
  batch_id?: string;
  page?: number;
  page_size?: number;
}): Promise<HistoryResponse> {
  const sp = new URLSearchParams();
  if (params?.verdict) sp.set("verdict", params.verdict);
  if (params?.media_type) sp.set("media_type", params.media_type);
  if (params?.q) sp.set("q", params.q);
  if (params?.batch_id) sp.set("batch_id", params.batch_id);
  if (params?.page) sp.set("page", String(params.page));
  if (params?.page_size) sp.set("page_size", String(params.page_size));

  const qs = sp.toString();
  const res = await fetch(`/api/v1/history${qs ? `?${qs}` : ""}`, { cache: "no-store" });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json();
}

export async function fetchModels(): Promise<ModelsResponse> {
  const res = await fetch("/api/v1/models", { cache: "no-store" });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json();
}

export async function patchModelSettings(payload: {
  model_id?: string;
  enabled?: boolean;
  threshold?: number;
  base_weight?: number;
  fusion_mode?: string;
}): Promise<ModelsResponse> {
  const res = await fetch("/api/v1/models", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json();
}
