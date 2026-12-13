from __future__ import annotations

import json
from typing import Any

from fastapi import HTTPException

from orchestrator.models import ArtifactBlock, LedgerEvent, SessionConfig, TurnResult

from .key_vault import ORDERED_PROVIDER_PREFIXES, PROVIDER_LABELS
from .schemas import (
    AccountValidateResponse,
    BlockResponse,
    EventResponse,
    SessionSettingsModel,
    TurnResponse,
)

__all__ = [
    "ORDERED_PROVIDER_PREFIXES",
    "PROVIDER_LABELS",
    "_block_to_schema",
    "_cfg_to_schema",
    "_event_to_schema",
    "_mask_key",
    "_schema_to_cfg",
    "_sse_event",
    "_turn_to_schema",
    "detect_provider_key",
]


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
