from __future__ import annotations

from typing import Callable

import litellm

from .ledger import LedgerStore
from .models import CompressionResult, EventKind, LedgerEvent, SessionConfig
from .tokens import count_message_tokens, evaluate_budget

SummarizerFn = Callable[[list[LedgerEvent], str], str]


DEFAULT_SUMMARY_PROMPT = (
    "Compress the following conversation span into a concise, factual state summary. "
    "Preserve all concrete decisions, constraints, file paths, symbol names, numbers, and open tasks. "
    "Omit filler and repetition."
)


class SpanCompressor:
    """Compresses older active CHAT_TURN spans into SPAN_SUMMARY ledger records."""

    def __init__(self, ledger: LedgerStore) -> None:
        self.ledger = ledger

    def compress_oldest_span(
        self,
        session_id: str,
        model: str,
        *,
        keep_recent_turns: int = 4,
        min_span_turns: int = 4,
        max_span_turns: int = 12,
        summarizer: SummarizerFn | None = None,
        layer_model: str | None = None,
    ) -> CompressionResult | None:
        """Compress the oldest contiguous span of active CHAT_TURN events."""
        active_turns = self.ledger.list_events(
            session_id,
            kinds={EventKind.CHAT_TURN},
            active_only=True,
        )
        compressible_count = len(active_turns) - max(0, keep_recent_turns)
        if compressible_count < max(1, min_span_turns):
            return None

        span_size = min(compressible_count, max(min_span_turns, max_span_turns))
        span_events = active_turns[:span_size]
        span_start = span_events[0].seq
        span_end = span_events[-1].seq

        summary_model = layer_model or model
        original_messages = [{"role": ev.role, "content": ev.content} for ev in span_events]
        original_tokens = count_message_tokens(original_messages, summary_model)

        if summarizer is not None:
            summary_body = summarizer(span_events, summary_model).strip()
        else:
            summary_body = self._summarize_with_llm_or_fallback(span_events, summary_model)

        formatted_summary = f"[Span Summary seq {span_start}..{span_end}]\n{summary_body}"
        summary_tokens = count_message_tokens(
            [{"role": "system", "content": formatted_summary}],
            summary_model,
        )

        summary_event, archived_count = self.ledger.commit_span_summary(
            session_id,
            span_start,
            span_end,
            formatted_summary,
            token_count=summary_tokens,
            metadata={
                "model": summary_model,
                "archived_turns": len(span_events),
                "original_tokens": original_tokens,
            },
        )

        return CompressionResult(
            session_id=session_id,
            summary_event=summary_event,
            span_start=span_start,
            span_end=span_end,
            archived_count=archived_count,
            original_tokens=original_tokens,
            summary_tokens=summary_tokens,
            model_used=summary_model,
        )

    def compress_to_fit(
        self,
        session_id: str,
        model: str,
        cfg: SessionConfig,
        *,
        extra_messages: list[dict[str, str]] | None = None,
        max_rounds: int = 4,
        summarizer: SummarizerFn | None = None,
    ) -> list[CompressionResult]:
        """Repeatedly compress oldest spans until active context fits under the handoff threshold."""
        results: list[CompressionResult] = []
        for _ in range(max(1, max_rounds)):
            packed = self._build_active_messages(session_id)
            if extra_messages:
                packed.extend(extra_messages)

            budget = evaluate_budget(
                packed,
                model,
                passthrough_limit=cfg.passthrough_token_limit,
                handoff_threshold_ratio=cfg.handoff_threshold_ratio,
                reserved_output_tokens=cfg.reserved_output_tokens,
                default_context_window=cfg.default_context_window,
            )
            if not budget.exceeds_handoff_threshold:
                break

            res = self.compress_oldest_span(
                session_id,
                model,
                keep_recent_turns=cfg.keep_recent_turns,
                min_span_turns=cfg.min_compress_turns,
                summarizer=summarizer,
                layer_model=cfg.layer_model,
            )
            if res is None:
                break
            results.append(res)

        return results

    def _build_active_messages(self, session_id: str) -> list[dict[str, str]]:
        events = self.ledger.list_events(session_id, active_only=True)
        messages: list[dict[str, str]] = []
        timeline: list[LedgerEvent] = []
        for ev in events:
            if ev.kind == EventKind.PINNED_RULE:
                messages.append({"role": "system", "content": f"[Pinned Rule] {ev.content}"})
            elif ev.kind == EventKind.ACTIVE_SPEC:
                messages.append({"role": "system", "content": f"[Active Spec] {ev.content}"})
            elif ev.kind in (EventKind.CHAT_TURN, EventKind.SPAN_SUMMARY):
                timeline.append(ev)

        timeline.sort(
            key=lambda e: (
                e.span_start if e.kind == EventKind.SPAN_SUMMARY and e.span_start is not None else e.seq,
                e.seq,
            )
        )
        for ev in timeline:
            messages.append({"role": ev.role, "content": ev.content})
        return messages

    def _summarize_with_llm_or_fallback(self, span_events: list[LedgerEvent], model: str) -> str:
        transcript = "\n".join(f"[{ev.seq}] {ev.role}: {ev.content}" for ev in span_events)
        try:
            response = litellm.completion(
                model=model,
                messages=[
                    {"role": "system", "content": DEFAULT_SUMMARY_PROMPT},
                    {"role": "user", "content": transcript},
                ],
            )
            text = (response.choices[0].message.content or "").strip()
            if text:
                return text
        except Exception:
            pass
        return self._deterministic_fallback(span_events)

    @staticmethod
    def _deterministic_fallback(span_events: list[LedgerEvent]) -> str:
        lines: list[str] = []
        for ev in span_events:
            compact = " ".join(ev.content.split())
            if len(compact) > 140:
                compact = compact[:137] + "..."
            lines.append(f"- {ev.role} (seq {ev.seq}): {compact}")
        return "\n".join(lines)
