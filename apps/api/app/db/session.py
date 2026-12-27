"""Async SQLAlchemy 2.0 session factory and retention cleanup."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from app.config import VeriLensSettings
from app.core.security import purge_job_media
from app.db.models import AnalysisJob, Base


def create_engine_and_sessionmaker(database_url: str) -> tuple[AsyncEngine, async_sessionmaker[AsyncSession]]:
    if database_url.startswith("sqlite"):
        # Ensure parent directory exists for file-backed SQLite DBs
        raw_path = database_url.split("///", 1)[-1]
        if raw_path and raw_path != ":memory:":
            Path(raw_path).parent.mkdir(parents=True, exist_ok=True)
        engine = create_async_engine(database_url, echo=False, connect_args={"check_same_thread": False})
    else:
        engine = create_async_engine(database_url, echo=False, pool_pre_ping=True)

    session_factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
    return engine, session_factory


async def init_db(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def purge_expired_media(session_factory: async_sessionmaker[AsyncSession], settings: VeriLensSettings) -> int:
    """Delete expired raw uploads and artifacts beyond MEDIA_RETENTION_HOURS TTL."""
    now = datetime.now(timezone.utc)
    purged = 0
    async with session_factory() as session:
        stmt = select(AnalysisJob).where(
            AnalysisJob.expires_at.is_not(None),
            AnalysisJob.expires_at < now,
            AnalysisJob.upload_path.is_not(None),
        )
        rows = (await session.scalars(stmt)).all()
        for row in rows:
            purge_job_media(row.id, settings)
            row.upload_path = None
            purged += 1
        if purged:
            await session.commit()
    return purged
