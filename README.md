# VeriLens

**Multimodal Deepfake & Synthetic Media Forensics Platform** — combining C2PA Content Credentials verification, a 4-pillar calibrated image ensemble, a dual-track spatio-temporal video engine, visual explainability artifacts (Heatmaps, Split Comparison, ELA, 2D FFT), and a dark-mode Next.js 15 Forensic Studio UI.

## Features

- **Layer 0 — Provenance, Metadata & Input Quality (`<250ms`)**
  - C2PA verification via `c2pa-python` (`C2PA_VERIFIED_CAMERA`, `C2PA_AI_DISCLOSED`, `C2PA_TAMPERED`, `C2PA_ABSENT`)
  - EXIF, ICC profile, PNG text chunks (`parameters`, `prompt`, `workflow`), SHA-256, and 64-bit DCT perceptual hash (`pHash`)
  - Input Quality Profiler: resolution check (`<256px`), Laplacian sharpness `blur_score`, 8×8 JPEG blockiness (`compression_severity`), and screenshot/graphic detection
- **Layer 1 — 4-Pillar Image Ensemble**
  - `M1` **SigLIP2 + DINOv2 LoRA Ensemble** (`Bombek1/ai-image-detector-siglip-dinov2`)
  - `M2` **Community Forensics ViT-Small** (`buildborderless/CommunityForensics-DeepfakeDet-ViT`)
  - `M3` **SigLIP2-512 Face Specialist** (`prithivMLmods/deepfake-detector-model-v1`, 1.3× aligned face crops)
  - `M4` **TruFor / ELA + 2D FFT + SRM Noiseprint** (`grip-unina/TruFor` / local OpenCV fallback)
  - Pluggable YAML registry (`config/models.yaml`) and scaffolding CLI (`scripts/add_model.py`)
- **Layer 2 — Dual-Track Spatio-Temporal Video Engine**
  - `PySceneDetect` shot-aware stratified frame sampling
  - **Track A:** Multi-face identity tracking (`Face_1`, …) scored by `GenConViT` + `M3`
  - **Track B:** Full-frame scoring + Farneback optical-flow jitter & embedding drift
  - Top-K Peak-Weighted Aggregation (70% top-20% contiguous window + 30% global median)
- **Layer 3 — Calibration, Dynamic Fusion & Uncertainty**
  - Per-model temperature scaling & piecewise isotonic calibration (`config/calibration.json`)
  - Quality-aware weighted log-odds fusion + optional Logistic Regression / LightGBM stacking meta-learner with automatic subset fallback
  - 3-signal uncertainty margin (`±δ%`), separate Reliability Index, 5-tier triage verdict (`VERIFIED_AUTHENTIC`, `LIKELY_REAL`, `INCONCLUSIVE`, `LIKELY_MANIPULATED`, `HIGH_CONFIDENCE_FAKE`), and manipulation attribution
- **User-Friendly Forensic Studio UI (`apps/web`)**
  - Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, Framer Motion, Recharts, TanStack Query
  - Built-in **How to use** guide modal, contextual `(?)` tooltips, 3-step first-time onboarding strip, and 6 pre-loaded demo gallery items with visual previews
  - Interactive Image Inspector (Original, Heatmap, draggable Split Compare slider, ELA, 2D FFT, zoom/pan, face boxes)
  - Video Studio (HTML5 player + synchronized `<canvas>` face boxes, frame-stepping, clickable Recharts temporal timeline, clickable face track strip)
  - Case History with Side-by-Side Comparison, Batch Queue (up to 50 files, CSV/JSON export), and Model Observatory
  - PDF/JSON forensic audit report export (`GET /api/v1/analyze/{id}/report.pdf`)
- **Security & Guardrails**
  - Magic-byte MIME verification, 25 MB image / 250 MB video limits, SSRF private-IP blocking on URL fetches, TTL media cleanup (`MEDIA_RETENTION_HOURS=24`), and optional Ephemeral Mode

## Compute Profiles

Set `VERILENS_COMPUTE_PROFILE`:

| Profile | Description |
| :--- | :--- |
| `lite` (default) | Local CPU / low-memory mode. Uses local spectral-semantic + ELA/FFT/SRM fallbacks when HuggingFace weights are not yet downloaded, and loads ONNX/PyTorch checkpoints automatically once prefetched. |
| `standard` | Full PyTorch FP16 GPU ensemble (recommended ≥12 GB VRAM). |
| `mock` | Deterministic fast synthetic inference for CI and Playwright E2E testing. |

## Quick Start (Local Development)

### 1. Backend API (port 8000)

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r apps/api/requirements.txt
$env:VERILENS_COMPUTE_PROFILE = "lite"
.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir apps/api --reload --host 127.0.0.1 --port 8000
```

### 2. Frontend Studio UI (port 3000)

```powershell
cd apps/web
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Interactive API docs are at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

### Optional: Prefetch Model Weights

```powershell
.venv\Scripts\python.exe scripts/download_models.py --profile lite
```

### Docker Compose

```bash
docker compose up --build
```

## Verification & CLI Tools

```powershell
# Backend & forensic test suite
.venv\Scripts\python.exe -m pytest -v

# Frontend checks
cd apps/web && npm run typecheck && npm run lint && npm run build

# End-to-end Playwright suite (starts FastAPI + Next.js in mock mode)
.venv\Scripts\python.exe scripts/run_e2e.py

# Fit per-model calibration parameters
.venv\Scripts\python.exe scripts/calibrate_ensemble.py --dataset ./eval_set

# Scaffold a new detector plugin in config/models.yaml
.venv\Scripts\python.exe scripts/add_model.py --id effort_aigi --repo YZY-stack/Effort-AIGI-Detection --slot M5
```
