from __future__ import annotations

from contextlib import asynccontextmanager
import hmac
import json
import logging
from pathlib import Path
import re
from typing import Any, Awaitable, Callable, Iterator
import uuid

from fastapi import FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from orchestrator.ledger import LedgerStore
from orchestrator.models import ArtifactBlock, EventKind, LedgerEvent, LimitReason, Message, SessionConfig, TurnResult
from orchestrator.router import WorkspaceRouter

from .schemas import (
    AccountValidateRequest,
    AccountValidateResponse,
    ArtifactIngestSliceRequest,
    ArtifactIngestSliceResponse,
    BlockRefineRequest,
    BlockResponse,
    BlockSaveRequest,
    BlockSliceRequest,
    BlockSliceResponse,
    BlockUpdateRequest,
    CompressionResponse,
    CompressRequest,
    EventResponse,
    HandoffRequest,
    HandoffResponse,
    ResumeActionRequest,
    RuleOrSpecRequest,
    SessionCreateRequest,
    SessionDetailResponse,
    SessionRenameRequest,
    SessionSettingsModel,
    SessionSettingsPatch,
    SessionSummaryResponse,
    TurnRequest,
    TurnResponse,
)
from .key_vault import AccountKeyVault
from .routes_accounts import accounts_router
from .routes_bridge import create_bridge_router
from .routes_models import models_router
from .runtime import ApiSettings, load_api_settings

_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")


def _resolve_request_id(raw_value: str | None) -> str:
    candidate = (raw_value or "").strip()
    if candidate and _REQUEST_ID_RE.match(candidate):
        return candidate
    return str(uuid.uuid4())

STATIC_DIR = Path(__file__).parent / "static"

# Ordered from most specific prefixes to broader fallbacks (e.g., sk-or- / sk-ant- before sk-)
ORDERED_PROVIDER_PREFIXES: tuple[tuple[str, str, str], ...] = (
    ("sk-or-v1-", "openrouter", "OpenRouter"),
    ("sk-or-", "openrouter", "OpenRouter"),
    ("sk-ant-api03-", "anthropic", "Anthropic"),
    ("sk-ant-sid01-", "anthropic", "Anthropic"),
    ("sk-ant-", "anthropic", "Anthropic"),
    ("AIza", "google", "Google / Gemini"),
    ("AQ.", "google", "Google / Gemini"),
    ("gsk_", "groq", "Groq"),
    ("xai-", "xai", "xAI"),
    ("hf_", "huggingface", "Hugging Face"),
    ("sk-proj-", "openai", "OpenAI"),
    ("sk-svcacct-", "openai", "OpenAI"),
    ("sk-admin-", "openai", "OpenAI"),
    ("sk-", "openai", "OpenAI"),
)

PROVIDER_LABELS: dict[str, str] = {
    "openrouter": "OpenRouter",
    "anthropic": "Anthropic",
    "google": "Google / Gemini",
    "openai": "OpenAI",
    "groq": "Groq",
    "xai": "xAI",
    "huggingface": "Hugging Face",
}


def _mask_key(key: str) -> str:
    if len(key) <= 10:
        return "••••••••"
    return f"{key[:8]}••••••{key[-4:]}"


def detect_provider_key(raw_key: str, override_provider_id: str | None = None) -> AccountValidateResponse:
    trimmed = raw_key.strip()
    if not trimmed:
        raise HTTPException(status_code=400, detail="API key cannot be empty.")

    for prefix, provider_id, provider_name in ORDERED_PROVIDER_PREFIXES:
        if trimmed.startswith(prefix):
            return AccountValidateResponse(
                accepted=True,
                provider_id=provider_id,
                provider_name=provider_name,
                matched_prefix=prefix,
                custom_format=False,
                masked_key=_mask_key(trimmed),
                message=f"Detected {provider_name} key ({prefix}).",
            )

    # Never reject a non-empty trimmed key solely because its prefix is new or unrecognized
    chosen_id = override_provider_id.strip().lower() if override_provider_id else None
    chosen_name = PROVIDER_LABELS.get(chosen_id, chosen_id) if chosen_id else "Custom format"
    msg = (
        f"Custom format key accepted for {chosen_name}."
        if chosen_id
        else "Custom format — select provider to connect."
    )
    return AccountValidateResponse(
        accepted=True,
        provider_id=chosen_id,
        provider_name=chosen_name,
        matched_prefix=None,
        custom_format=True,
        masked_key=_mask_key(trimmed),
        message=msg,
    )


def _cfg_to_schema(cfg: SessionConfig) -> SessionSettingsModel:
    return SessionSettingsModel(**cfg.__dict__)


def _schema_to_cfg(model: SessionSettingsModel) -> SessionConfig:
    return SessionConfig(**model.model_dump())


def _event_to_schema(ev: LedgerEvent) -> EventResponse:
    return EventResponse(
        event_id=ev.event_id,
        session_id=ev.session_id,
        seq=ev.seq,
        kind=ev.kind,
        role=ev.role,
        content=ev.content,
        status=ev.status,
        supersedes_id=ev.supersedes_id,
        span_start=ev.span_start,
        span_end=ev.span_end,
        token_count=ev.token_count,
        metadata=ev.metadata,
        created_at=ev.created_at,
    )


def _block_to_schema(blk: ArtifactBlock) -> BlockResponse:
    return BlockResponse(
        session_id=blk.session_id,
        block_id=blk.block_id,
        title=blk.title,
        content=blk.content,
        status=blk.status,
        model_used=blk.model_used,
        tail_anchor=blk.tail_anchor,
        updated_at=blk.updated_at,
        pre_handoff_length=blk.pre_handoff_length,
        handoff_added_text=blk.handoff_added_text,
        mime_type=blk.mime_type,
        image_data_url=blk.image_data_url,
        image_width=blk.image_width,
        image_height=blk.image_height,
        file_size_bytes=blk.file_size_bytes,
    )


def _turn_to_schema(res: TurnResult, *, partial_block_id: str | None = None) -> TurnResponse:
    return TurnResponse(
        content=res.content,
        model_used=res.model_used,
        used_layer=res.used_layer,
        reason=res.reason,
        prompt_tokens=res.prompt_tokens,
        completion_tokens=res.completion_tokens,
        limit_reached=res.limit_reached,
        limit_reason=res.limit_reason,
        suggested_actions=res.suggested_actions,
        compressed_spans=res.compressed_spans,
        fallback_from=res.fallback_from,
        partial_block_id=partial_block_id,
        image_url=res.image_url,
        artifact_block_id=res.artifact_block_id,
    )


def _sse_event(event_name: str, payload: dict[str, Any]) -> str:
    return f"event: {event_name}\ndata: {json.dumps(payload, default=str)}\n\n"


def create_app(
    *,
    db_path: str | Path | None = None,
    cors_origins: list[str] | None = None,
    cors_origin_regex: str | None = None,
    settings: ApiSettings | None = None,
    key_vault: AccountKeyVault | None = None,
    ui_dist_dir: str | Path | None = None,
) -> FastAPI:
    """Create a decoupled FastAPI application backed by the core orchestrator engine."""
    resolved = settings or load_api_settings()
    if resolved.is_vercel and resolved.service_secret is None:
        logging.warning(
            "VERCEL=1 is set without LOOMA_BACKEND_SHARED_SECRET; service-token auth is disabled."
        )

    final_db_path = str(db_path) if db_path is not None else resolved.db_path
    final_origins = cors_origins if cors_origins is not None else resolved.cors_origins
    final_regex = cors_origin_regex if cors_origin_regex is not None else resolved.cors_origin_regex

    ledger = LedgerStore(final_db_path)
    vault = key_vault or AccountKeyVault()
    router = WorkspaceRouter(ledger, key_vault=vault)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        try:
            yield
        finally:
            ledger.close()

    application = FastAPI(
        title="Continuum Multi-AI Workspace API",
        version="0.4.0",
        description="Decoupled FastAPI backend for the Continuum multi-AI orchestrator.",
        lifespan=lifespan,
    )
    application.state.ledger = ledger
    application.state.router = router
    application.state.key_vault = vault
    application.include_router(accounts_router)
    application.include_router(models_router)
    application.include_router(create_bridge_router(resolved))

    application.add_middleware(
        CORSMiddleware,
        allow_origins=final_origins,
        allow_origin_regex=final_regex,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.middleware("http")
    async def service_auth_and_request_id(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        request_id = _resolve_request_id(request.headers.get("X-Request-Id"))

        if resolved.service_secret is not None:
            is_public = request.method == "OPTIONS" or (
                request.method == "GET" and request.url.path == "/health"
            )
            if not is_public:
                provided = request.headers.get("X-Looma-Service-Token", "")
                if not provided or not hmac.compare_digest(
                    provided.encode("utf-8"),
                    resolved.service_secret.encode("utf-8"),
                ):
                    return JSONResponse(
                        status_code=401,
                        content={"detail": "Invalid or missing service token"},
                        headers={"X-Request-Id": request_id},
                    )

        response = await call_next(request)
        response.headers["X-Request-Id"] = request_id
        return response

    @application.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "engine": "continuum-orchestrator"}

    @application.post("/api/accounts/validate", response_model=AccountValidateResponse)
    def validate_account_key(req: AccountValidateRequest) -> AccountValidateResponse:
        return detect_provider_key(req.api_key, req.provider_id)

    @application.get("/test-ui", response_class=HTMLResponse)
    def test_ui() -> HTMLResponse:
        html_path = STATIC_DIR / "test_ui.html"
        if not html_path.exists():
            raise HTTPException(status_code=404, detail="Test UI page not found.")
        return HTMLResponse(content=html_path.read_text(encoding="utf-8"))

    # --- Sessions & Settings ---

    @application.get("/api/sessions", response_model=list[SessionSummaryResponse])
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

    @application.post("/api/sessions", response_model=SessionDetailResponse)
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

    @application.get("/api/sessions/{session_id}", response_model=SessionDetailResponse)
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

    @application.patch("/sessions/{session_id}", response_model=SessionDetailResponse)
    @application.patch("/api/sessions/{session_id}", response_model=SessionDetailResponse)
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

    @application.delete("/sessions/{session_id}")
    @application.delete("/api/sessions/{session_id}")
    def delete_session(session_id: str) -> dict[str, object]:
        deleted = ledger.delete_session(session_id)
        if not deleted:
            raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
        return {"deleted": True, "session_id": session_id}

    @application.get("/api/sessions/{session_id}/settings", response_model=SessionSettingsModel)
    def get_session_settings(session_id: str) -> SessionSettingsModel:
        cfg = ledger.ensure_session(session_id)
        return _cfg_to_schema(cfg)

    @application.patch("/api/sessions/{session_id}/settings", response_model=SessionSettingsModel)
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

    # --- Turns, SSE Streaming & Limit-Pause Resume ---

    @application.post("/api/sessions/{session_id}/turns", response_model=TurnResponse)
    def send_turn(session_id: str, req: TurnRequest) -> TurnResponse:
        cfg = ledger.ensure_session(session_id)
        history = (
            [Message(role=m.role, content=m.content, name=m.name) for m in req.history]
            if req.history
            else None
        )
        res = router.send_turn(
            session_id,
            req.prompt,
            req.model,
            history=history,
            multi_model_enabled=req.multi_model_enabled,
            config=cfg,
            completion_kwargs=req.completion_kwargs,
            active_block_ids=req.active_block_ids,
        )
        return _turn_to_schema(res)

    @application.post("/api/sessions/{session_id}/turns/stream")
    def stream_turn_sse(session_id: str, req: TurnRequest) -> StreamingResponse:
        cfg = ledger.ensure_session(session_id)

        def event_generator() -> Iterator[str]:
            try:
                for chunk in router.stream_turn(
                    session_id,
                    req.prompt,
                    req.model,
                    multi_model_enabled=req.multi_model_enabled or True,
                    config=cfg,
                    completion_kwargs=req.completion_kwargs,
                    active_block_ids=req.active_block_ids,
                    target_block_id=req.target_block_id,
                    target_block_title=req.target_block_title,
                ):
                    if not chunk.done:
                        yield _sse_event(
                            "delta",
                            {"delta": chunk.delta, "model_used": chunk.model_used},
                        )
                    else:
                        if chunk.result is not None:
                            payload = _turn_to_schema(
                                chunk.result,
                                partial_block_id=chunk.partial_block_id,
                            ).model_dump(mode="json")
                            if chunk.result.artifact_block_id:
                                blk = ledger.get_block(session_id, chunk.result.artifact_block_id)
                                if blk is not None:
                                    payload["block"] = _block_to_schema(blk).model_dump(mode="json")
                            ev_name = "limit_pause" if chunk.result.limit_reached else "done"
                            yield _sse_event(ev_name, payload)
                        else:
                            yield _sse_event("done", {"model_used": chunk.model_used})
            except Exception as exc:
                yield _sse_event("error", {"detail": str(exc)})

        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @application.post("/api/sessions/{session_id}/resume")
    def resume_after_limit(session_id: str, req: ResumeActionRequest) -> dict[str, Any]:
        cfg = ledger.ensure_session(session_id)

        if req.action == "handoff_block":
            if not req.block_id:
                raise HTTPException(
                    status_code=400,
                    detail="block_id is required when action='handoff_block'.",
                )
            try:
                ho = router.handoff_block(
                    session_id,
                    req.block_id,
                    req.model,
                    continuation_instruction=req.continuation_instruction,
                    mark_committed=req.mark_committed,
                    completion_kwargs=req.completion_kwargs,
                )
            except KeyError as exc:
                raise HTTPException(status_code=404, detail=str(exc)) from exc
            except Exception as exc:
                pause = router._handle_limit_pause(
                    session_id=session_id,
                    model=req.model,
                    cfg=cfg,
                    prompt_tokens=0,
                    limit_reason=LimitReason.PROVIDER_ERROR,
                    reason_text=f"Provider error on {req.model}: {exc}",
                )
                return {
                    "action": req.action,
                    "turn": _turn_to_schema(pause, partial_block_id=req.block_id).model_dump(mode="json"),
                    "block": None,
                }
            return {
                "action": "handoff_block",
                "handoff": HandoffResponse(
                    block=_block_to_schema(ho.block),
                    appended_text=ho.appended_text,
                    overlap_trimmed=ho.overlap_trimmed,
                    model_used=ho.model_used,
                    prompt_tokens=ho.prompt_tokens,
                    completion_tokens=ho.completion_tokens,
                    tail_anchor_used=ho.packet.tail_anchor,
                ).model_dump(mode="json"),
            }

        # switch_model or retry: re-run on the requested model in orchestrated mode
        prompt = req.prompt
        if not prompt:
            turns = ledger.list_events(session_id, kinds={EventKind.CHAT_TURN}, active_only=True)
            user_turns = [t for t in turns if t.role == "user"]
            if not user_turns:
                raise HTTPException(
                    status_code=400,
                    detail="No prompt provided and no prior user turn found to resume.",
                )
            prompt = user_turns[-1].content

        try:
            res = router.send_turn(
                session_id,
                prompt,
                req.model,
                multi_model_enabled=True,
                config=cfg,
                active_block_ids=req.active_block_ids,
                completion_kwargs=req.completion_kwargs,
            )
        except Exception as exc:
            res = router._handle_limit_pause(
                session_id=session_id,
                model=req.model,
                cfg=cfg,
                prompt_tokens=0,
                limit_reason=LimitReason.PROVIDER_ERROR,
                reason_text=f"Provider error on {req.model}: {exc}",
            )

        turn_payload = _turn_to_schema(res).model_dump(mode="json")
        block_payload = None
        if res.artifact_block_id:
            blk = ledger.get_block(session_id, res.artifact_block_id)
            if blk is not None:
                block_payload = _block_to_schema(blk).model_dump(mode="json")
        return {
            "action": req.action,
            "turn": turn_payload,
            "block": block_payload,
        }

    # --- WebSocket Streaming & Resume ---

    @application.websocket("/ws/sessions/{session_id}")
    async def session_websocket(websocket: WebSocket, session_id: str) -> None:
        await websocket.accept()
        try:
            while True:
                data = await websocket.receive_json()
                msg_type = data.get("type", "turn")
                cfg = ledger.ensure_session(session_id)

                if msg_type == "turn":
                    prompt = str(data.get("prompt", ""))
                    model = str(data.get("model", ""))
                    if not prompt or not model:
                        await websocket.send_json(
                            {"type": "error", "detail": "Both 'prompt' and 'model' are required."}
                        )
                        continue

                    for chunk in router.stream_turn(
                        session_id,
                        prompt,
                        model,
                        multi_model_enabled=bool(data.get("multi_model_enabled", True)),
                        config=cfg,
                        active_block_ids=data.get("active_block_ids"),
                        target_block_id=data.get("target_block_id"),
                        target_block_title=data.get("target_block_title"),
                        completion_kwargs=data.get("completion_kwargs"),
                    ):
                        if not chunk.done:
                            await websocket.send_json(
                                {
                                    "type": "delta",
                                    "delta": chunk.delta,
                                    "model_used": chunk.model_used,
                                }
                            )
                        elif chunk.result is not None:
                            payload = _turn_to_schema(
                                chunk.result,
                                partial_block_id=chunk.partial_block_id,
                            ).model_dump(mode="json")
                            frame_type = "limit_pause" if chunk.result.limit_reached else "done"
                            await websocket.send_json({"type": frame_type, **payload})

                elif msg_type == "resume":
                    action = str(data.get("action", "switch_model"))
                    target_model = str(data.get("model", ""))
                    if not target_model:
                        await websocket.send_json(
                            {"type": "error", "detail": "'model' is required for resume."}
                        )
                        continue

                    if action == "handoff_block":
                        block_id = data.get("block_id")
                        if not block_id:
                            await websocket.send_json(
                                {"type": "error", "detail": "'block_id' is required for handoff_block."}
                            )
                            continue
                        try:
                            ho = router.handoff_block(
                                session_id,
                                str(block_id),
                                target_model,
                                continuation_instruction=data.get("continuation_instruction"),
                                mark_committed=bool(data.get("mark_committed", True)),
                            )
                            await websocket.send_json(
                                {
                                    "type": "resumed",
                                    "action": "handoff_block",
                                    "block": _block_to_schema(ho.block).model_dump(mode="json"),
                                    "appended_text": ho.appended_text,
                                    "overlap_trimmed": ho.overlap_trimmed,
                                    "model_used": ho.model_used,
                                }
                            )
                        except KeyError as exc:
                            await websocket.send_json({"type": "error", "detail": str(exc)})
                    else:
                        prompt = data.get("prompt")
                        if not prompt:
                            turns = ledger.list_events(
                                session_id, kinds={EventKind.CHAT_TURN}, active_only=True
                            )
                            user_turns = [t for t in turns if t.role == "user"]
                            prompt = user_turns[-1].content if user_turns else ""
                        if not prompt:
                            await websocket.send_json(
                                {"type": "error", "detail": "No prompt available to resume."}
                            )
                            continue
                        for chunk in router.stream_turn(
                            session_id,
                            str(prompt),
                            target_model,
                            multi_model_enabled=True,
                            config=cfg,
                            active_block_ids=data.get("active_block_ids"),
                        ):
                            if not chunk.done:
                                await websocket.send_json(
                                    {
                                        "type": "delta",
                                        "delta": chunk.delta,
                                        "model_used": chunk.model_used,
                                    }
                                )
                            elif chunk.result is not None:
                                payload = _turn_to_schema(
                                    chunk.result,
                                    partial_block_id=chunk.partial_block_id,
                                ).model_dump(mode="json")
                                frame_type = "limit_pause" if chunk.result.limit_reached else "done"
                                await websocket.send_json(
                                    {"type": frame_type, "resumed_action": action, **payload}
                                )
                else:
                    await websocket.send_json(
                        {"type": "error", "detail": f"Unsupported message type '{msg_type}'."}
                    )
        except WebSocketDisconnect:
            return

    # --- Rules & Specs ---

    @application.post("/api/sessions/{session_id}/rules", response_model=EventResponse)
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

    @application.post("/api/sessions/{session_id}/specs", response_model=EventResponse)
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

    # --- Artifact Blocks & Slices ---

    @application.get("/api/sessions/{session_id}/blocks", response_model=list[BlockResponse])
    def list_blocks(session_id: str) -> list[BlockResponse]:
        return [_block_to_schema(b) for b in ledger.list_blocks(session_id)]

    @application.post("/api/sessions/{session_id}/blocks", response_model=BlockResponse)
    def save_block(session_id: str, req: BlockSaveRequest) -> BlockResponse:
        cfg = ledger.ensure_session(session_id)
        blk = router.artifacts.save_block(
            session_id,
            req.block_id,
            req.title,
            req.content,
            status=req.status,
            model_used=req.model_used,
            tail_chars=cfg.tail_anchor_chars,
            record_ref=req.record_ref,
        )
        return _block_to_schema(blk)

    @application.get("/api/sessions/{session_id}/blocks/{block_id}", response_model=BlockResponse)
    def get_block(session_id: str, block_id: str) -> BlockResponse:
        blk = ledger.get_block(session_id, block_id)
        if blk is None:
            raise HTTPException(status_code=404, detail=f"Block '{block_id}' not found.")
        return _block_to_schema(blk)

    @application.put("/sessions/{session_id}/blocks/{block_id}", response_model=BlockResponse)
    @application.put("/api/sessions/{session_id}/blocks/{block_id}", response_model=BlockResponse)
    def update_block(
        session_id: str,
        block_id: str,
        req: BlockUpdateRequest,
    ) -> BlockResponse:
        cfg = ledger.ensure_session(session_id)
        try:
            blk = router.artifacts.update_block(
                session_id,
                block_id,
                content=req.content,
                title=req.title,
                status=req.status,
                model_used=req.model_used,
                tail_chars=cfg.tail_anchor_chars,
                record_ref=True,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return _block_to_schema(blk)

    @application.post("/sessions/{session_id}/blocks/{block_id}/refine", response_model=BlockResponse)
    @application.post("/api/sessions/{session_id}/blocks/{block_id}/refine", response_model=BlockResponse)
    def refine_block(
        session_id: str,
        block_id: str,
        req: BlockRefineRequest,
    ) -> BlockResponse:
        if not req.instruction.strip():
            raise HTTPException(status_code=400, detail="Refinement instruction cannot be empty.")
        try:
            blk = router.refine_block(
                session_id,
                block_id,
                req.instruction.strip(),
                model=req.model,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return _block_to_schema(blk)

    @application.post("/sessions/{session_id}/artifacts/slice", response_model=ArtifactIngestSliceResponse)
    @application.post("/api/sessions/{session_id}/artifacts/slice", response_model=ArtifactIngestSliceResponse)
    def ingest_and_slice_artifact(
        session_id: str,
        req: ArtifactIngestSliceRequest,
    ) -> ArtifactIngestSliceResponse:
        cfg = ledger.ensure_session(session_id)
        blk, slices, estimated_tokens = router.artifacts.ingest_and_slice_artifact(
            session_id,
            req.filename,
            req.content,
            block_id=req.block_id,
            max_lines_per_slice=req.max_lines_per_slice,
            max_tokens_per_slice=req.max_tokens_per_slice,
            model=req.model,
            tail_chars=cfg.tail_anchor_chars,
            mime_type=req.mime_type,
            image_data_url=req.image_data_url,
            image_width=req.image_width,
            image_height=req.image_height,
            file_size_bytes=req.file_size_bytes,
        )
        return ArtifactIngestSliceResponse(
            block=_block_to_schema(blk),
            slice_count=len(slices),
            estimated_tokens=estimated_tokens,
            slices=[
                BlockSliceResponse(
                    session_id=sl.session_id,
                    block_id=sl.block_id,
                    title=sl.title,
                    status=sl.status,
                    content=sl.content,
                    start_line=sl.start_line,
                    end_line=sl.end_line,
                    total_lines=sl.total_lines,
                    truncated=sl.truncated,
                    token_count=sl.token_count,
                    tail_anchor=sl.tail_anchor,
                    formatted=router.artifacts.format_slice_for_prompt(sl),
                )
                for sl in slices
            ],
        )

    @application.post(
        "/api/sessions/{session_id}/blocks/{block_id}/slice",
        response_model=BlockSliceResponse,
    )
    def slice_block(
        session_id: str,
        block_id: str,
        req: BlockSliceRequest,
    ) -> BlockSliceResponse:
        try:
            sl = router.artifacts.slice_block(
                session_id,
                block_id,
                start_line=req.start_line,
                end_line=req.end_line,
                max_tokens=req.max_tokens,
                model=req.model,
                tail_only=req.tail_only,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return BlockSliceResponse(
            session_id=sl.session_id,
            block_id=sl.block_id,
            title=sl.title,
            status=sl.status,
            content=sl.content,
            start_line=sl.start_line,
            end_line=sl.end_line,
            total_lines=sl.total_lines,
            truncated=sl.truncated,
            token_count=sl.token_count,
            tail_anchor=sl.tail_anchor,
            formatted=router.artifacts.format_slice_for_prompt(sl),
        )

    # --- Span Compression & Block Handoffs ---

    @application.post("/api/sessions/{session_id}/compress", response_model=CompressionResponse)
    def compress_span(session_id: str, req: CompressRequest) -> CompressionResponse:
        cfg = ledger.ensure_session(session_id)
        comp = router.compressor.compress_oldest_span(
            session_id,
            req.model,
            keep_recent_turns=(
                req.keep_recent_turns if req.keep_recent_turns is not None else cfg.keep_recent_turns
            ),
            min_span_turns=(
                req.min_span_turns if req.min_span_turns is not None else cfg.min_compress_turns
            ),
            max_span_turns=req.max_span_turns,
            layer_model=cfg.layer_model,
        )
        if comp is None:
            return CompressionResponse(compressed=False)
        return CompressionResponse(
            compressed=True,
            span_start=comp.span_start,
            span_end=comp.span_end,
            archived_count=comp.archived_count,
            original_tokens=comp.original_tokens,
            summary_tokens=comp.summary_tokens,
            model_used=comp.model_used,
            summary_event=_event_to_schema(comp.summary_event),
        )

    @application.post("/api/sessions/{session_id}/handoffs", response_model=HandoffResponse)
    def handoff_block(session_id: str, req: HandoffRequest) -> HandoffResponse:
        ledger.ensure_session(session_id)
        try:
            ho = router.handoff_block(
                session_id,
                req.block_id,
                req.target_model,
                source_model=req.source_model,
                continuation_instruction=req.continuation_instruction,
                mark_committed=req.mark_committed,
                tail_chars=req.tail_chars,
                completion_kwargs=req.completion_kwargs,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return HandoffResponse(
            block=_block_to_schema(ho.block),
            appended_text=ho.appended_text,
            overlap_trimmed=ho.overlap_trimmed,
            model_used=ho.model_used,
            prompt_tokens=ho.prompt_tokens,
            completion_tokens=ho.completion_tokens,
            tail_anchor_used=ho.packet.tail_anchor,
        )

    resolved_dist = (
        Path(ui_dist_dir)
        if ui_dist_dir is not None
        else Path(__file__).resolve().parent.parent / "ui" / "dist"
    )
    index_html = resolved_dist / "index.html"
    if index_html.is_file():
        assets_dir = resolved_dist / "assets"
        if assets_dir.is_dir():
            application.mount(
                "/assets",
                StaticFiles(directory=str(assets_dir)),
                name="ui-assets",
            )

        @application.get("/", include_in_schema=False)
        def serve_spa_root() -> FileResponse:
            return FileResponse(str(index_html))

        @application.get("/{full_path:path}", include_in_schema=False)
        def serve_spa_fallback(full_path: str) -> FileResponse:
            reserved_prefixes = (
                "api/",
                "sessions/",
                "accounts",
                "models",
                "ws/",
                "health",
                "test-ui",
                "docs",
                "redoc",
                "openapi.json",
            )
            if full_path == "api" or full_path.startswith(reserved_prefixes):
                raise HTTPException(status_code=404, detail="Not found.")
            candidate = (resolved_dist / full_path).resolve()
            if candidate.is_file() and resolved_dist.resolve() in candidate.parents:
                return FileResponse(str(candidate))
            return FileResponse(str(index_html))

    return application


app = create_app()
