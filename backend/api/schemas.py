from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from orchestrator.models import BlockStatus, EventKind, LimitReason, RecordStatus


class SessionSettingsModel(BaseModel):
    passthrough_token_limit: int = Field(default=30_000, ge=1_000)
    handoff_threshold_ratio: float = Field(default=0.85, gt=0.1, le=0.99)
    reserved_output_tokens: int = Field(default=2_048, ge=0)
    default_context_window: int = Field(default=128_000, ge=1_024)
    layer_mode: Literal["auto", "manual"] = "auto"
    layer_model: str | None = None
    auto_switch_on_limit: bool = False  # False = Ask on limit, True = Auto switch on limit
    fallback_models: list[str] = Field(default_factory=list)
    auto_compress: bool = True
    keep_recent_turns: int = Field(default=4, ge=0)
    min_compress_turns: int = Field(default=4, ge=1)
    max_artifact_slice_tokens: int = Field(default=800, ge=64)
    tail_anchor_chars: int = Field(default=250, ge=0)


class SessionSettingsPatch(BaseModel):
    passthrough_token_limit: int | None = Field(default=None, ge=1_000)
    handoff_threshold_ratio: float | None = Field(default=None, gt=0.1, le=0.99)
    reserved_output_tokens: int | None = Field(default=None, ge=0)
    default_context_window: int | None = Field(default=None, ge=1_024)
    layer_mode: Literal["auto", "manual"] | None = None
    layer_model: str | None = None
    auto_switch_on_limit: bool | None = None
    fallback_models: list[str] | None = None
    auto_compress: bool | None = None
    keep_recent_turns: int | None = Field(default=None, ge=0)
    min_compress_turns: int | None = Field(default=None, ge=1)
    max_artifact_slice_tokens: int | None = Field(default=None, ge=64)
    tail_anchor_chars: int | None = Field(default=None, ge=0)


class SessionCreateRequest(BaseModel):
    session_id: str | None = None
    title: str | None = None
    model: str | None = None
    settings: SessionSettingsModel | None = None


class SessionRenameRequest(BaseModel):
    title: str


class SessionSummaryResponse(BaseModel):
    session_id: str
    title: str | None = None
    last_active_model: str | None = None
    created_at: float
    updated_at: float
    settings: SessionSettingsModel


class EventResponse(BaseModel):
    event_id: str
    session_id: str
    seq: int
    kind: EventKind
    role: str
    content: str
    status: RecordStatus
    supersedes_id: str | None = None
    span_start: int | None = None
    span_end: int | None = None
    token_count: int = 0
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: float


class BlockResponse(BaseModel):
    session_id: str
    block_id: str
    title: str
    content: str
    status: BlockStatus
    model_used: str | None = None
    tail_anchor: str = ""
    updated_at: float
    pre_handoff_length: int | None = None
    handoff_added_text: str | None = None
    mime_type: str | None = None
    image_data_url: str | None = None
    image_width: int | None = None
    image_height: int | None = None
    file_size_bytes: int | None = None


class SessionDetailResponse(BaseModel):
    session_id: str
    title: str | None = None
    last_active_model: str | None = None
    settings: SessionSettingsModel
    events: list[EventResponse]
    blocks: list[BlockResponse]


class MessageInput(BaseModel):
    role: str
    content: str
    name: str | None = None


class TurnRequest(BaseModel):
    prompt: str
    model: str
    history: list[MessageInput] | None = None
    multi_model_enabled: bool = False
    active_block_ids: list[str] | None = None
    target_block_id: str | None = None
    target_block_title: str | None = None
    completion_kwargs: dict[str, Any] | None = None


class TurnResponse(BaseModel):
    content: str
    model_used: str
    used_layer: bool
    reason: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    limit_reached: bool = False
    limit_reason: LimitReason | None = None
    suggested_actions: list[str] = Field(default_factory=list)
    compressed_spans: int = 0
    fallback_from: str | None = None
    partial_block_id: str | None = None
    image_url: str | None = None
    artifact_block_id: str | None = None


class ResumeActionRequest(BaseModel):
    action: Literal["switch_model", "retry", "handoff_block"]
    model: str
    prompt: str | None = None
    active_block_ids: list[str] | None = None
    block_id: str | None = None
    continuation_instruction: str | None = None
    mark_committed: bool = True
    completion_kwargs: dict[str, Any] | None = None


class RuleOrSpecRequest(BaseModel):
    content: str
    supersedes_id: str | None = None


class BlockSaveRequest(BaseModel):
    block_id: str
    title: str
    content: str
    status: BlockStatus = BlockStatus.DRAFT
    model_used: str | None = None
    record_ref: bool = True


class BlockUpdateRequest(BaseModel):
    content: str
    title: str | None = None
    status: BlockStatus | None = None
    model_used: str | None = None


class BlockRefineRequest(BaseModel):
    instruction: str
    model: str | None = None


class BlockSliceRequest(BaseModel):
    start_line: int = Field(default=1, ge=1)
    end_line: int | None = None
    max_tokens: int | None = Field(default=None, ge=16)
    model: str = "gpt-4o"
    tail_only: bool = False


class BlockSliceResponse(BaseModel):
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
    formatted: str


class CompressRequest(BaseModel):
    model: str = "gpt-4o"
    keep_recent_turns: int | None = Field(default=None, ge=0)
    min_span_turns: int | None = Field(default=None, ge=1)
    max_span_turns: int = Field(default=12, ge=1)


class CompressionResponse(BaseModel):
    compressed: bool
    span_start: int | None = None
    span_end: int | None = None
    archived_count: int = 0
    original_tokens: int = 0
    summary_tokens: int = 0
    model_used: str | None = None
    summary_event: EventResponse | None = None


class HandoffRequest(BaseModel):
    block_id: str
    target_model: str
    source_model: str | None = None
    continuation_instruction: str | None = None
    mark_committed: bool = True
    tail_chars: int = Field(default=400, ge=0)
    completion_kwargs: dict[str, Any] | None = None


class HandoffResponse(BaseModel):
    block: BlockResponse
    appended_text: str
    overlap_trimmed: int
    model_used: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    tail_anchor_used: str = ""


class AccountValidateRequest(BaseModel):
    api_key: str
    provider_id: str | None = None


class AccountValidateResponse(BaseModel):
    accepted: bool
    provider_id: str | None = None
    provider_name: str
    matched_prefix: str | None = None
    custom_format: bool = False
    masked_key: str
    message: str


class ArtifactIngestSliceRequest(BaseModel):
    filename: str
    content: str = ""
    block_id: str | None = None
    max_lines_per_slice: int = Field(default=120, ge=1)
    max_tokens_per_slice: int = Field(default=800, ge=32)
    model: str = "gpt-4o"
    mime_type: str | None = None
    image_data_url: str | None = None
    image_width: int | None = None
    image_height: int | None = None
    file_size_bytes: int | None = None


class ArtifactIngestSliceResponse(BaseModel):
    block: BlockResponse
    slice_count: int
    estimated_tokens: int
    slices: list[BlockSliceResponse]
