from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, Query

from orchestrator.ledger import LedgerStore
from orchestrator.models import EventKind, SessionConfig

from .schemas import (
    EventResponse,
    RuleOrSpecRequest,
    SessionCreateRequest,
    SessionDetailResponse,
    SessionRenameRequest,
    SessionSettingsModel,
    SessionSettingsPatch,
    SessionSummaryResponse,
)
from .serializers import (
    _block_to_schema,
    _cfg_to_schema,
    _event_to_schema,
    _schema_to_cfg,
)


def create_sessions_router(ledger: LedgerStore) -> APIRouter:
    """Create the sessions, settings, rules, and specs router."""
    api_router = APIRouter(tags=["sessions"])

    @api_router.get("/api/sessions", response_model=list[SessionSummaryResponse])
    def list_sessions() -> list[SessionSummaryResponse]:
        items = ledger.list_sessions()
        return [
            SessionSummaryResponse(
                session_id=str(item["session_id"]),
                title=str(item.get("title") or item["session_id"]),
                last_active_model=item["last_active_model"],  # type: ignore[arg-type]
                created_at=float(item["created_at"]),  # type: ignore[arg-type]
                updated_at=float(item["updated_at"]),  # type: ignore[arg-type]
                settings=_cfg_to_schema(item["config"]),  # type: ignore[arg-type]
            )
            for item in items
        ]

    @api_router.post("/api/sessions", response_model=SessionDetailResponse)
    def create_session(req: SessionCreateRequest) -> SessionDetailResponse:
        session_id = req.session_id or f"sess-{uuid.uuid4().hex[:8]}"
        cfg = _schema_to_cfg(req.settings) if req.settings else SessionConfig()
        stored_cfg = ledger.ensure_session(session_id, config=cfg, model=req.model)
        if req.settings is not None:
            stored_cfg = ledger.update_session_config(session_id, cfg)
        if req.title and req.title.strip():
            ledger.rename_session(session_id, req.title.strip())
        return SessionDetailResponse(
            session_id=session_id,
            title=ledger.get_session_title(session_id),
            last_active_model=ledger.get_last_active_model(session_id),
            settings=_cfg_to_schema(stored_cfg),
            events=[_event_to_schema(e) for e in ledger.list_events(session_id, active_only=True)],
            blocks=[_block_to_schema(b) for b in ledger.list_blocks(session_id)],
        )

    @api_router.get("/api/sessions/{session_id}", response_model=SessionDetailResponse)
    def get_session(
        session_id: str,
        include_inactive: bool = Query(default=False),
    ) -> SessionDetailResponse:
        cfg = ledger.get_session_config(session_id)
        if cfg is None:
            raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
        return SessionDetailResponse(
            session_id=session_id,
            title=ledger.get_session_title(session_id),
            last_active_model=ledger.get_last_active_model(session_id),
            settings=_cfg_to_schema(cfg),
            events=[
                _event_to_schema(e)
                for e in ledger.list_events(session_id, active_only=not include_inactive)
            ],
            blocks=[_block_to_schema(b) for b in ledger.list_blocks(session_id)],
        )

    @api_router.patch("/sessions/{session_id}", response_model=SessionDetailResponse)
    @api_router.patch("/api/sessions/{session_id}", response_model=SessionDetailResponse)
    def rename_session(session_id: str, req: SessionRenameRequest) -> SessionDetailResponse:
        try:
            new_title = ledger.rename_session(session_id, req.title)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        cfg = ledger.get_session_config(session_id) or SessionConfig()
        return SessionDetailResponse(
            session_id=session_id,
            title=new_title,
            last_active_model=ledger.get_last_active_model(session_id),
            settings=_cfg_to_schema(cfg),
            events=[_event_to_schema(e) for e in ledger.list_events(session_id, active_only=True)],
            blocks=[_block_to_schema(b) for b in ledger.list_blocks(session_id)],
        )

    @api_router.delete("/sessions/{session_id}")
    @api_router.delete("/api/sessions/{session_id}")
    def delete_session(session_id: str) -> dict[str, object]:
        deleted = ledger.delete_session(session_id)
        if not deleted:
            raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
        return {"deleted": True, "session_id": session_id}

    @api_router.get("/api/sessions/{session_id}/settings", response_model=SessionSettingsModel)
    def get_session_settings(session_id: str) -> SessionSettingsModel:
        cfg = ledger.ensure_session(session_id)
        return _cfg_to_schema(cfg)

    @api_router.patch("/api/sessions/{session_id}/settings", response_model=SessionSettingsModel)
    def patch_session_settings(
        session_id: str,
        patch: SessionSettingsPatch,
    ) -> SessionSettingsModel:
        current = ledger.ensure_session(session_id)
        merged = dict(current.__dict__)
        updates = patch.model_dump(exclude_unset=True)
        merged.update(updates)
        updated_cfg = ledger.update_session_config(session_id, SessionConfig(**merged))
        return _cfg_to_schema(updated_cfg)

    @api_router.post("/api/sessions/{session_id}/rules", response_model=EventResponse)
    def add_rule(session_id: str, req: RuleOrSpecRequest) -> EventResponse:
        ledger.ensure_session(session_id)
        ev = ledger.append_event(
            session_id,
            EventKind.PINNED_RULE,
            role="system",
            content=req.content,
            supersedes_id=req.supersedes_id,
        )
        return _event_to_schema(ev)

    @api_router.post("/api/sessions/{session_id}/specs", response_model=EventResponse)
    def add_spec(session_id: str, req: RuleOrSpecRequest) -> EventResponse:
        ledger.ensure_session(session_id)
        ev = ledger.append_event(
            session_id,
            EventKind.ACTIVE_SPEC,
            role="system",
            content=req.content,
            supersedes_id=req.supersedes_id,
        )
        return _event_to_schema(ev)

    return api_router
