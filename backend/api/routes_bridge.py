from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from orchestrator.tokens import count_message_tokens

from .runtime import ApiSettings


class BridgeMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(..., min_length=1)


class BridgeStatusResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: str = "looma-backend"
    version: str = "0.4.0"
    auth_enabled: bool
    vercel_mode: bool
    capabilities: list[str]


class BridgeCompressRequest(BaseModel):
    messages: list[BridgeMessage] = Field(..., min_length=1)
    max_tokens: int = Field(default=1200, ge=128, le=32000)
    keep_recent: int = Field(default=4, ge=0, le=20)
    model: str = Field(default="gpt-4o-mini")


class BridgeCompressResponse(BaseModel):
    summary: str
    originalTokens: int
    compressedTokens: int
    keptRecent: int


def _summarize_older_messages(
    older: list[BridgeMessage],
    *,
    max_tokens: int,
    model: str,
) -> str:
    """Deterministically compress older turns into a bulleted summary within max_tokens."""
    if not older:
        return ""

    # Scale per-bullet character cap to keep summaries compact and bounded by max_tokens.
    per_bullet_chars = min(180, max(40, (max_tokens * 3) // max(1, len(older))))
    bullets: list[str] = []
    for msg in older:
        compact = " ".join(msg.content.split())
        if len(compact) > per_bullet_chars:
            compact = compact[: per_bullet_chars - 3].rstrip() + "..."
        bullets.append(f"- {msg.role}: {compact}")

    # Drop oldest bullets if many turns still exceed max_tokens.
    while len(bullets) > 1:
        candidate = "\n".join(bullets)
        if count_message_tokens([{"role": "system", "content": candidate}], model) <= max_tokens:
            return candidate
        bullets.pop(0)

    summary = bullets[0]
    while len(summary) > 16 and (
        count_message_tokens([{"role": "system", "content": summary}], model) > max_tokens
    ):
        summary = summary[: max(16, (len(summary) * 3) // 4)].rstrip() + "..."
    return summary


def create_bridge_router(settings: ApiSettings) -> APIRouter:
    """Create the stateless /api/bridge router (no SQLite or LedgerStore access)."""
    router = APIRouter(prefix="/api/bridge", tags=["bridge"])

    @router.get("/status", response_model=BridgeStatusResponse)
    def bridge_status() -> BridgeStatusResponse:
        return BridgeStatusResponse(
            status="ok",
            service="looma-backend",
            version="0.4.0",
            auth_enabled=bool(settings.service_secret),
            vercel_mode=bool(settings.is_vercel),
            capabilities=["span_compression", "artifact_slicing", "handoff"],
        )

    @router.post("/compress", response_model=BridgeCompressResponse)
    def bridge_compress(req: BridgeCompressRequest) -> BridgeCompressResponse:
        raw_messages: list[dict[str, Any]] = [
            {"role": msg.role, "content": msg.content} for msg in req.messages
        ]
        original_tokens = count_message_tokens(raw_messages, req.model)

        if req.keep_recent == 0:
            older = req.messages
            recent: list[BridgeMessage] = []
        else:
            older = req.messages[: -req.keep_recent]
            recent = req.messages[-req.keep_recent :]

        summary = _summarize_older_messages(
            older,
            max_tokens=req.max_tokens,
            model=req.model,
        )

        compressed_payload: list[dict[str, Any]] = []
        if summary:
            compressed_payload.append({"role": "system", "content": summary})
        compressed_payload.extend({"role": msg.role, "content": msg.content} for msg in recent)
        compressed_tokens = count_message_tokens(compressed_payload, req.model)

        return BridgeCompressResponse(
            summary=summary,
            originalTokens=original_tokens,
            compressedTokens=compressed_tokens,
            keptRecent=len(recent),
        )

    return router
