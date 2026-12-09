from __future__ import annotations

from typing import Any

import litellm

from .artifacts import ArtifactManager
from .ledger import LedgerStore
from .models import (
    BlockStatus,
    EventKind,
    HandoffPacket,
    HandoffResult,
)
from .tokens import count_message_tokens


class BlockHandoffManager:
    """Hands off DRAFT/PARTIAL artifact blocks to another model for seamless continuation."""

    def __init__(self, ledger: LedgerStore, artifacts: ArtifactManager | None = None) -> None:
        self.ledger = ledger
        self.artifacts = artifacts or ArtifactManager(ledger)

    def prepare_handoff(
        self,
        session_id: str,
        block_id: str,
        target_model: str,
        *,
        source_model: str | None = None,
        continuation_instruction: str | None = None,
        tail_chars: int = 400,
    ) -> HandoffPacket:
        """Assemble a compact handoff packet with rules, specs, summaries, and tail anchor."""
        block = self.ledger.get_block(session_id, block_id)
        if block is None:
            raise KeyError(f"ArtifactBlock '{block_id}' not found in session '{session_id}'.")

        pinned_rules = [
            ev.content
            for ev in self.ledger.list_events(
                session_id, kinds={EventKind.PINNED_RULE}, active_only=True
            )
        ]
        active_specs = [
            ev.content
            for ev in self.ledger.list_events(
                session_id, kinds={EventKind.ACTIVE_SPEC}, active_only=True
            )
        ]
        recent_summaries = [
            ev.content
            for ev in self.ledger.list_events(
                session_id, kinds={EventKind.SPAN_SUMMARY}, active_only=True
            )[-2:]
        ]

        tail_anchor = block.content[-tail_chars:] if tail_chars > 0 else block.tail_anchor
        instruction = (
            continuation_instruction
            or f"Continue writing '{block.title}' seamlessly from the exact end of the tail anchor without repeating prior text."
        )

        packet = HandoffPacket(
            session_id=session_id,
            block_id=block.block_id,
            block_title=block.title,
            block_status=block.status,
            source_model=source_model or block.model_used or self.ledger.get_last_active_model(session_id),
            target_model=target_model,
            tail_anchor=tail_anchor,
            pinned_rules=pinned_rules,
            active_specs=active_specs,
            recent_summaries=recent_summaries,
            continuation_instruction=instruction,
        )
        messages = self.build_handoff_messages(packet)
        packet.estimated_tokens = count_message_tokens(messages, target_model)
        return packet

    @staticmethod
    def build_handoff_messages(packet: HandoffPacket) -> list[dict[str, Any]]:
        """Format a HandoffPacket into system and user messages for LiteLLM."""
        messages: list[dict[str, Any]] = [
            {
                "role": "system",
                "content": (
                    "You are continuing an in-progress artifact block handed off from another model. "
                    "Continue immediately from the exact end of the tail anchor. "
                    "Do not repeat already-written text or add preamble."
                ),
            }
        ]
        for rule in packet.pinned_rules:
            messages.append({"role": "system", "content": f"[Pinned Rule] {rule}"})
        for spec in packet.active_specs:
            messages.append({"role": "system", "content": f"[Active Spec] {spec}"})
        for summary in packet.recent_summaries:
            messages.append({"role": "system", "content": summary})

        user_payload = (
            f"Artifact: {packet.block_title} (id={packet.block_id}, status={packet.block_status.value})\n"
            f"Handoff from: {packet.source_model or 'unknown'} -> {packet.target_model}\n\n"
            f"Tail anchor (do NOT repeat this text; continue directly after it):\n"
            f"<<<TAIL_ANCHOR>>>\n{packet.tail_anchor}\n<<<END_TAIL_ANCHOR>>>\n\n"
            f"Instruction: {packet.continuation_instruction}"
        )
        messages.append({"role": "user", "content": user_payload})
        return messages

    def execute_handoff(
        self,
        session_id: str,
        block_id: str,
        target_model: str,
        *,
        source_model: str | None = None,
        continuation_instruction: str | None = None,
        mark_committed: bool = True,
        tail_chars: int = 400,
        completion_kwargs: dict[str, Any] | None = None,
    ) -> HandoffResult:
        """Execute block continuation on target_model, stitch without overlap, and persist."""
        self.ledger.ensure_session(session_id)
        block = self.ledger.get_block(session_id, block_id)
        if block is None:
            raise KeyError(f"ArtifactBlock '{block_id}' not found in session '{session_id}'.")

        packet = self.prepare_handoff(
            session_id,
            block_id,
            target_model,
            source_model=source_model,
            continuation_instruction=continuation_instruction,
            tail_chars=tail_chars,
        )
        messages = self.build_handoff_messages(packet)

        response = litellm.completion(
            model=target_model,
            messages=messages,
            **(completion_kwargs or {}),
        )
        raw_continuation = response.choices[0].message.content or ""
        usage = getattr(response, "usage", None)
        completion_tokens = int(getattr(usage, "completion_tokens", 0) or 0)

        pre_handoff_len = len(block.content)
        merged_content, trimmed_continuation, overlap_len = self.stitch_continuation(
            block.content,
            raw_continuation,
        )
        new_status = BlockStatus.COMMITTED if mark_committed else BlockStatus.PARTIAL

        updated_block = self.artifacts.save_block(
            session_id,
            block.block_id,
            block.title,
            merged_content,
            status=new_status,
            model_used=target_model,
            record_ref=True,
            pre_handoff_length=pre_handoff_len,
            handoff_added_text=trimmed_continuation,
        )
        self.ledger.set_last_active_model(session_id, target_model)
        self.ledger.append_event(
            session_id,
            EventKind.CHAT_TURN,
            role="assistant",
            content=f"[Handoff Continuation for {block.block_id}] {trimmed_continuation}",
            token_count=completion_tokens,
            metadata={
                "model": target_model,
                "handoff_from": packet.source_model,
                "block_id": block.block_id,
                "overlap_trimmed": overlap_len,
            },
        )

        return HandoffResult(
            block=updated_block,
            packet=packet,
            appended_text=trimmed_continuation,
            overlap_trimmed=overlap_len,
            model_used=target_model,
            prompt_tokens=packet.estimated_tokens,
            completion_tokens=completion_tokens,
        )

    @staticmethod
    def stitch_continuation(existing: str, continuation: str, *, max_overlap: int = 300) -> tuple[str, str, int]:
        """Stitch continuation onto existing text, removing any repeated suffix/prefix overlap."""
        if not existing or not continuation:
            return existing + continuation, continuation, 0

        max_check = min(len(existing), len(continuation), max_overlap)
        overlap = 0
        for size in range(max_check, 0, -1):
            if existing.endswith(continuation[:size]):
                overlap = size
                break

        trimmed = continuation[overlap:]
        return existing + trimmed, trimmed, overlap
