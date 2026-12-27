"""Analysis ingestion, batch queueing, SSE streaming, demo execution, and feedback routes."""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import timedelta
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse
from sse_starlette.sse import EventSourceResponse

from app.core.demos import ensure_demo_assets
from app.core.provenance import compute_sha256
from app.core.security import (
    MediaValidationError,
    download_validated_url,
    enforce_size_limit,
    utc_now,
    validate_magic_bytes,
)
from app.core.pipeline import generate_job_id
from app.db.models import AnalysisJob, FeedbackEntry
from app.schemas.forensic import (
    AnalysisMode,
    AnalyzeResponse,
    BatchResponse,
    FeedbackRequest,
    FeedbackResponse,
    ForensicReport,
)

router = APIRouter(prefix="/api/v1", tags=["analysis"])


async def _enqueue_file_bytes(
    *,
    request: Request,
    background_tasks: BackgroundTasks,
    raw_bytes: bytes,
    filename: str,
    mode: AnalysisMode,
    enable_tta: bool,
    batch_id: str | None = None,
) -> AnalyzeResponse:
    settings = request.app.state.settings
    session_factory = request.app.state.session_factory
    pipeline = request.app.state.pipeline

    try:
        detected = validate_magic_bytes(raw_bytes[:64])
        enforce_size_limit(len(raw_bytes), detected.media_type, settings)
    except MediaValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    job_id = generate_job_id()
    upload_dir = settings.uploads_dir / job_id
    upload_dir.mkdir(parents=True, exist_ok=True)
    safe_name = Path(filename or f"upload{detected.extension}").name
    target_path = upload_dir / f"source{detected.extension}"
    target_path.write_bytes(raw_bytes)

    sha256 = compute_sha256(raw_bytes)
    async with session_factory() as session:
        row = AnalysisJob(
            id=job_id,
            batch_id=batch_id,
            filename=safe_name,
            media_type=detected.media_type,
            sha256=sha256,
            mode=mode.value,
            compute_profile=settings.compute_profile,
            status="queued",
            upload_path=str(target_path),
            created_at=utc_now(),
            expires_at=utc_now() + timedelta(hours=settings.media_retention_hours),
        )
        session.add(row)
        await session.commit()

    background_tasks.add_task(
        pipeline.execute_job,
        job_id=job_id,
        file_path=target_path,
        filename=safe_name,
        media_type=detected.media_type,
        mime_type=detected.mime_type,
        mode=mode,
        enable_tta=enable_tta,
    )

    return AnalyzeResponse(
        job_id=job_id,
        status="queued",
        media_type=detected.media_type,
        filename=safe_name,
        stream_url=f"/api/v1/analyze/{job_id}/stream",
        report_url=f"/api/v1/analyze/{job_id}",
    )


@router.post("/analyze", response_model=AnalyzeResponse)
async def analyze_media(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile | None = File(default=None),
    url: str | None = Form(default=None),
    demo_id: str | None = Form(default=None),
    mode: AnalysisMode = Form(default=AnalysisMode.DEEP),
    enable_tta: bool = Form(default=False),
) -> AnalyzeResponse:
    settings = request.app.state.settings

    if file is not None:
        raw_bytes = await file.read()
        filename = file.filename or "upload.bin"
        return await _enqueue_file_bytes(
            request=request,
            background_tasks=background_tasks,
            raw_bytes=raw_bytes,
            filename=filename,
            mode=mode,
            enable_tta=enable_tta,
        )

    if demo_id:
        demos = {d.id: d for d in ensure_demo_assets(settings)}
        demo = demos.get(demo_id)
        if demo is None or not demo.path.exists():
            raise HTTPException(status_code=404, detail=f"Demo asset {demo_id!r} not found.")
        return await _enqueue_file_bytes(
            request=request,
            background_tasks=background_tasks,
            raw_bytes=demo.path.read_bytes(),
            filename=demo.filename,
            mode=mode,
            enable_tta=enable_tta,
        )

    if url:
        try:
            raw_bytes, _, filename = await download_validated_url(url, settings)
        except MediaValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Failed to download URL media: {exc}") from exc
        return await _enqueue_file_bytes(
            request=request,
            background_tasks=background_tasks,
            raw_bytes=raw_bytes,
            filename=filename,
            mode=mode,
            enable_tta=enable_tta,
        )

    raise HTTPException(status_code=400, detail="Provide one of 'file', 'url', or 'demo_id'.")


@router.post("/analyze/batch", response_model=BatchResponse)
async def analyze_batch(
    request: Request,
    background_tasks: BackgroundTasks,
    files: list[UploadFile] = File(...),
    mode: AnalysisMode = Form(default=AnalysisMode.FAST),
    enable_tta: bool = Form(default=False),
) -> BatchResponse:
    if not files:
        raise HTTPException(status_code=400, detail="At least one file is required for batch analysis.")
    if len(files) > 50:
        raise HTTPException(status_code=400, detail="Batch uploads are limited to 50 files per batch.")

    batch_id = f"batch_{uuid.uuid4().hex[:8]}"
    job_ids: list[str] = []
    for upload in files:
        raw_bytes = await upload.read()
        resp = await _enqueue_file_bytes(
            request=request,
            background_tasks=background_tasks,
            raw_bytes=raw_bytes,
            filename=upload.filename or "batch_item.bin",
            mode=mode,
            enable_tta=enable_tta,
            batch_id=batch_id,
        )
        job_ids.append(resp.job_id)

    return BatchResponse(batch_id=batch_id, job_ids=job_ids, total_files=len(job_ids))


@router.get("/analyze/{job_id}/stream")
async def stream_analysis(job_id: str, request: Request) -> EventSourceResponse:
    session_factory = request.app.state.session_factory
    event_bus = request.app.state.event_bus

    async with session_factory() as session:
        job = await session.get(AnalysisJob, job_id)
        if job is None:
            raise HTTPException(status_code=404, detail=f"Job {job_id!r} not found.")

    async def _gen():
        async for evt in event_bus.subscribe(job_id):
            if await request.is_disconnected():
                break
            yield evt
            await asyncio.sleep(0)

    return EventSourceResponse(
        _gen(),
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/analyze/{job_id}")
async def get_analysis_report(job_id: str, request: Request):
    session_factory = request.app.state.session_factory
    async with session_factory() as session:
        job = await session.get(AnalysisJob, job_id)
        if job is None:
            raise HTTPException(status_code=404, detail=f"Job {job_id!r} not found.")
        if job.status == "failed":
            return JSONResponse(
                status_code=500,
                content={"job_id": job_id, "status": "failed", "error": job.error_message},
            )
        if job.status != "completed" or not job.report_json:
            return JSONResponse(
                status_code=202,
                content={"job_id": job_id, "status": job.status, "filename": job.filename},
            )
        return ForensicReport.model_validate(json.loads(job.report_json))


@router.post("/analyze/{job_id}/feedback", response_model=FeedbackResponse)
async def submit_feedback(job_id: str, payload: FeedbackRequest, request: Request) -> FeedbackResponse:
    session_factory = request.app.state.session_factory
    async with session_factory() as session:
        job = await session.get(AnalysisJob, job_id)
        if job is None:
            raise HTTPException(status_code=404, detail=f"Job {job_id!r} not found.")
        now = utc_now()
        entry = FeedbackEntry(
            job_id=job_id,
            label=payload.label,
            notes=payload.notes,
            created_at=now,
        )
        session.add(entry)
        await session.commit()
        return FeedbackResponse(job_id=job_id, label=payload.label, recorded_at=now)


@router.get("/demos")
async def list_demos(request: Request) -> list[dict]:
    settings = request.app.state.settings
    demos = ensure_demo_assets(settings)
    return [
        {
            "id": d.id,
            "title": d.title,
            "subtitle": d.subtitle,
            "media_type": d.media_type,
            "filename": d.filename,
            "expected_signal": d.expected_signal,
            "tags": list(d.tags),
            "preview_url": f"/demo-assets/{d.filename}",
        }
        for d in demos
    ]
