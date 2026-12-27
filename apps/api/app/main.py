"""FastAPI application entrypoint, CORS, static artifact mounting, and lifespan warmup."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select

from app.config import VeriLensSettings, get_settings
from app.core.demos import ensure_demo_assets
from app.core.events import ForensicEventBus
from app.core.pipeline import ForensicPipeline
from app.db.models import ModelRuntimeState
from app.db.session import create_engine_and_sessionmaker, init_db, purge_expired_media
from app.models.base import ModelRegistry
from app.routes import analyze, history, models, reports


def create_app(custom_settings: VeriLensSettings | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        settings = custom_settings or get_settings()
        settings.ensure_directories()
        demo_dir = settings.repo_root / "data" / "demos"
        ensure_demo_assets(settings)

        engine, session_factory = create_engine_and_sessionmaker(settings.database_url)
        await init_db(engine)
        await purge_expired_media(session_factory, settings)

        registry = ModelRegistry(settings=settings)
        # Restore persisted model runtime overrides (enable/disable, threshold, weights)
        async with session_factory() as session:
            saved_states = (await session.scalars(select(ModelRuntimeState))).all()
            for st in saved_states:
                if st.model_id in registry.entries:
                    registry.entries[st.model_id].enabled = st.enabled
                    registry.entries[st.model_id].threshold = st.threshold
                    registry.entries[st.model_id].base_weight = st.base_weight

        registry.warmup()
        event_bus = ForensicEventBus()
        pipeline = ForensicPipeline(
            settings=settings,
            registry=registry,
            event_bus=event_bus,
            session_factory=session_factory,
        )

        app.state.settings = settings
        app.state.engine = engine
        app.state.session_factory = session_factory
        app.state.registry = registry
        app.state.event_bus = event_bus
        app.state.pipeline = pipeline

        app.mount("/artifacts", StaticFiles(directory=str(settings.artifacts_dir)), name="artifacts")
        app.mount("/demo-assets", StaticFiles(directory=str(demo_dir)), name="demo-assets")

        try:
            yield
        finally:
            await engine.dispose()

    app = FastAPI(
        title="VeriLens Forensic Engine API",
        version="0.1.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(analyze.router)
    app.include_router(history.router)
    app.include_router(models.router)
    app.include_router(reports.router)

    @app.get("/health")
    async def health_check() -> dict:
        settings: VeriLensSettings = app.state.settings
        return {
            "status": "ok",
            "compute_profile": settings.compute_profile,
            "loaded_models": sum(
                1 for e in app.state.registry.entries.values() if e.detector and e.detector.loaded
            ),
        }

    return app


app = create_app()
