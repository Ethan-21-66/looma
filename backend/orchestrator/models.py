from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Any
import time
import uuid


class EventKind(str, Enum):
    PINNED_RULE = "PINNED_RULE"
    ACTIVE_SPEC = "ACTIVE_SPEC"
    ARTIFACT_REF = "ARTIFACT_REF"
    CHAT_TURN = "CHAT_TURN"
    SPAN_SUMMARY = "SPAN_SUMMARY"


class RecordStatus(str, Enum):
    ACTIVE = "ACTIVE"
    SUPERSEDED = "SUPERSEDED"
    ARCHIVED = "ARCHIVED"


class BlockStatus(str, Enum):
    DRAFT = "DRAFT"
    PARTIAL = "PARTIAL"
    COMMITTED = "COMMITTED"


class LimitReason(str, Enum):
    CONTEXT_THRESHOLD = "CONTEXT_THRESHOLD"
    RATE_OR_QUOTA_LIMIT = "RATE_OR_QUOTA_LIMIT"
    PROVIDER_ERROR = "PROVIDER_ERROR"


@dataclass
class Message:
    role: str
    content: str
    name: str | None = None

    def to_litellm(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"role": self.role, "content": self.content}
        if self.name:
            payload["name"] = self.name
        return payload


@dataclass
class LedgerEvent:
    session_id: str
    seq: int
    kind: EventKind
    role: str
    content: str
    event_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    status: RecordStatus = RecordStatus.ACTIVE
    supersedes_id: str | None = None
    span_start: int | None = None
    span_end: int | None = None
    token_count: int = 0
    metadata: dict[str, Any] = field(default_factory=dict)
    created_at: float = field(default_factory=time.time)


@dataclass
class ArtifactBlock:
    session_id: str
    block_id: str
    title: str
    content: str
    status: BlockStatus = BlockStatus.DRAFT
    model_used: str | None = None
    tail_anchor: str = ""
    updated_at: float = field(default_factory=time.time)
    pre_handoff_length: int | None = None
    handoff_added_text: str | None = None
    mime_type: str | None = None
    image_data_url: str | None = None
    image_width: int | None = None
    image_height: int | None = None
    file_size_bytes: int | None = None


@dataclass
class SessionConfig:
    passthrough_token_limit: int = 30_000
    handoff_threshold_ratio: float = 0.85
    reserved_output_tokens: int = 2_048
    default_context_window: int = 128_000
    layer_mode: str = "auto"  # "auto" | "manual"
    layer_model: str | None = None
    auto_switch_on_limit: bool = False
    fallback_models: list[str] = field(default_factory=list)
    auto_compress: bool = True
    keep_recent_turns: int = 4
    min_compress_turns: int = 4
    max_artifact_slice_tokens: int = 800
    tail_anchor_chars: int = 250


@dataclass
class TurnResult:
    content: str
    model_used: str
    used_layer: bool
    reason: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    limit_reached: bool = False
    limit_reason: LimitReason | None = None
    suggested_actions: list[str] = field(default_factory=list)
    compressed_spans: int = 0
    fallback_from: str | None = None
    image_url: str | None = None
    artifact_block_id: str | None = None


@dataclass
class StreamChunk:
    delta: str
    model_used: str
    done: bool = False
    result: TurnResult | None = None
    partial_block_id: str | None = None


@dataclass
class CompressionResult:
    session_id: str
    summary_event: LedgerEvent
    span_start: int
    span_end: int
    archived_count: int
    original_tokens: int
    summary_tokens: int
    model_used: str


@dataclass
class ArtifactSlice:
    session_id: str
    block_id: str
    title: str
    status: BlockStatus
    content: str
    start_line: int
    end_line: int
    total_lines: int
    truncated: bool
    token_count: int
    tail_anchor: str = ""


@dataclass
class HandoffPacket:
    session_id: str
    block_id: str
    block_title: str
    block_status: BlockStatus
    source_model: str | None
    target_model: str
    tail_anchor: str
    pinned_rules: list[str] = field(default_factory=list)
    active_specs: list[str] = field(default_factory=list)
    recent_summaries: list[str] = field(default_factory=list)
    continuation_instruction: str = ""
    estimated_tokens: int = 0


@dataclass
class HandoffResult:
    block: ArtifactBlock
    packet: HandoffPacket
    appended_text: str
    overlap_trimmed: int
    model_used: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
