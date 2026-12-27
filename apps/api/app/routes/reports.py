"""Forensic PDF audit report route (fully populated in Milestone 5)."""

from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response

from app.db.models import AnalysisJob
from app.schemas.forensic import ForensicReport

router = APIRouter(prefix="/api/v1", tags=["reports"])


@router.get("/analyze/{job_id}/report.pdf")
async def download_report_pdf(job_id: str, request: Request) -> Response:
    from app.core.report_pdf import render_forensic_pdf

    session_factory = request.app.state.session_factory
    settings = request.app.state.settings

    async with session_factory() as session:
        job = await session.get(AnalysisJob, job_id)
        if job is None:
            raise HTTPException(status_code=404, detail=f"Job {job_id!r} not found.")
        if job.status != "completed" or not job.report_json:
            raise HTTPException(status_code=409, detail="Report is not ready for PDF export yet.")
        report = ForensicReport.model_validate(json.loads(job.report_json))

    pdf_bytes = render_forensic_pdf(report, artifacts_dir=settings.artifacts_dir)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="verilens_report_{job_id}.pdf"'},
    )
