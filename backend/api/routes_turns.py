from __future__ import annotations

from typing import Any, Iterator

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse

from orchestrator.ledger import LedgerStore
from orchestrator.models import EventKind, LimitReason, Message
from orchestrator.router import WorkspaceRouter

from .schemas import (
    CompressionResponse,
    CompressRequest,
    HandoffResponse,
    ResumeActionRequest,
    TurnRequest,
    TurnResponse,
)
from .serializers import (
    _block_to_schema,
    _event_to_schema,
    _sse_event,
    _turn_to_schema,
)


def create_turns_router(ledger: LedgerStore, router: WorkspaceRouter) -> APIRouter:
    """Create the turns, SSE streaming, limit-pause resume, compression, and WebSocket router."""
    api_router = APIRouter(tags=["turns"])

    @api_router.post("/api/sessions/{session_id}/turns", response_model=TurnResponse)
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

    @api_router.post("/api/sessions/{session_id}/turns/stream")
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

    @api_router.post("/api/sessions/{session_id}/resume")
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

    @api_router.post("/api/sessions/{session_id}/compress", response_model=CompressionResponse)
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

    @api_router.websocket("/ws/sessions/{session_id}")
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

    return api_router
