"""Paginated and filterable case history routes."""

from __future__ import annotations

from fastapi import APIRouter, Query, Request
from sqlalchemy import func, or_, select

from app.db.models import AnalysisJob
from app.schemas.forensic import HistoryItem, HistoryResponse, SuspectedType, VerdictTier

router = APIRouter(prefix="/api/v1", tags=["history"])


@router.get("/history", response_model=HistoryResponse)
async def get_history(
    request: Request,
    verdict: str | None = Query(default=None),
    media_type: str | None = Query(default=None),
    q: str | None = Query(default=None),
    batch_id: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
) -> HistoryResponse:
    session_factory = request.app.state.session_factory
    filters = []
    if verdict:
        filters.append(AnalysisJob.verdict_tier == verdict)
    if media_type:
        filters.append(AnalysisJob.media_type == media_type)
    if batch_id:
        filters.append(AnalysisJob.batch_id == batch_id)
    if q:
        like_pat = f"%{q.strip()}%"
        filters.append(or_(AnalysisJob.filename.ilike(like_pat), AnalysisJob.id.ilike(like_pat)))

    async with session_factory() as session:
        count_stmt = select(func.count()).select_from(AnalysisJob)
        items_stmt = select(AnalysisJob).order_by(AnalysisJob.created_at.desc())
        if filters:
            count_stmt = count_stmt.where(*filters)
            items_stmt = items_stmt.where(*filters)

        total = int(await session.scalar(count_stmt) or 0)
        rows = (
            await session.scalars(items_stmt.offset((page - 1) * page_size).limit(page_size))
        ).all()

    items = [
        HistoryItem(
            job_id=r.id,
            filename=r.filename,
            media_type=r.media_type,
            sha256=r.sha256,
            created_at=r.created_at,
            status=r.status,
            verdict_tier=VerdictTier(r.verdict_tier) if r.verdict_tier else None,
            fake_probability=r.fake_probability,
            uncertainty_margin=r.uncertainty_margin,
            reliability_score=r.reliability_score,
            suspected_type=SuspectedType(r.suspected_type) if r.suspected_type else None,
            processing_time_ms=r.processing_time_ms,
            thumbnail_url=r.thumbnail_url,
            batch_id=r.batch_id,
        )
        for r in rows
    ]
    return HistoryResponse(items=items, total=total, page=page, page_size=page_size)
