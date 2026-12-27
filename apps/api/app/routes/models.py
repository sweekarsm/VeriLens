"""Model Observatory & Calibration Console routes (GET/PATCH /api/v1/models)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from app.core.calibration import load_calibration_config
from app.db.models import ModelRuntimeState
from app.schemas.forensic import ModelPatchRequest, ModelStatusItem

router = APIRouter(prefix="/api/v1", tags=["models"])


@router.get("/models")
async def list_models(request: Request) -> dict:
    registry = request.app.state.registry
    settings = request.app.state.settings
    cal_cfg = load_calibration_config(settings.calibration_config_path)
    cal_models = cal_cfg.get("models") or {}

    items: list[ModelStatusItem] = []
    for mid, entry in registry.entries.items():
        spec = entry.spec
        cal_entry = cal_models.get(mid) or {}
        vram = (
            int(spec.get("vram_mb_standard", 1500))
            if settings.compute_profile == "standard"
            else int(spec.get("vram_mb_lite", 320))
        )
        items.append(
            ModelStatusItem(
                id=mid,
                slot=spec.get("slot", ""),
                display_name=spec.get("display_name", mid),
                modality=spec.get("modality", "image"),
                role=spec.get("role", ""),
                repo_id=spec.get("repo_id", ""),
                specialty=spec.get("specialty", ""),
                enabled=entry.enabled,
                loaded=bool(entry.detector.loaded) if entry.detector else False,
                healthy=bool(entry.detector.healthy) if entry.detector else False,
                requires_face=bool(spec.get("requires_face", False)),
                base_weight=round(entry.base_weight, 4),
                threshold=round(entry.threshold, 4),
                avg_latency_ms=entry.detector.avg_latency_ms if entry.detector else 0.0,
                vram_mb=vram,
                temperature=float(cal_entry.get("temperature", 1.0)),
                calibration_metrics=cal_entry.get("metrics") or {},
            )
        )

    return {
        "compute_profile": settings.compute_profile,
        "fusion_mode": registry.fusion_mode,
        "models": [item.model_dump() for item in items],
    }


@router.patch("/models")
async def patch_models(payload: ModelPatchRequest, request: Request) -> dict:
    registry = request.app.state.registry
    session_factory = request.app.state.session_factory

    if payload.fusion_mode is not None:
        allowed = {"quality_aware_log_odds", "stacking_meta_learner"}
        if payload.fusion_mode not in allowed:
            raise HTTPException(status_code=400, detail=f"Invalid fusion_mode; expected one of {sorted(allowed)}")
        registry.fusion_mode = payload.fusion_mode

    if payload.model_id:
        entry = registry.entries.get(payload.model_id)
        if entry is None:
            raise HTTPException(status_code=404, detail=f"Model {payload.model_id!r} not found.")
        if payload.enabled is not None:
            entry.enabled = payload.enabled
        if payload.threshold is not None:
            entry.threshold = payload.threshold
        if payload.base_weight is not None:
            entry.base_weight = payload.base_weight

        async with session_factory() as session:
            state = await session.get(ModelRuntimeState, payload.model_id)
            if state is None:
                state = ModelRuntimeState(
                    model_id=payload.model_id,
                    enabled=entry.enabled,
                    threshold=entry.threshold,
                    base_weight=entry.base_weight,
                )
                session.add(state)
            else:
                state.enabled = entry.enabled
                state.threshold = entry.threshold
                state.base_weight = entry.base_weight
            await session.commit()

    return await list_models(request)
