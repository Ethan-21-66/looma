from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import litellm


@dataclass(frozen=True)
class BudgetEvaluation:
    prompt_tokens: int
    context_window: int
    handoff_ceiling_tokens: int
    within_passthrough_limit: bool
    exceeds_handoff_threshold: bool


def get_context_window(model: str, default_window: int = 128_000) -> int:
    """Resolve model context window from LiteLLM metadata with a safe fallback."""
    try:
        max_tokens = litellm.get_max_tokens(model)
        if max_tokens and int(max_tokens) > 0:
            return int(max_tokens)
    except Exception:
        pass
    return default_window


def count_message_tokens(messages: list[dict[str, Any]], model: str) -> int:
    """Count tokens using LiteLLM's token_counter with a character fallback."""
    if not messages:
        return 0
    try:
        return int(litellm.token_counter(model=model, messages=messages))
    except Exception:
        total_chars = sum(len(str(m.get("content", ""))) for m in messages)
        return max(1, total_chars // 4)


def evaluate_budget(
    messages: list[dict[str, Any]],
    model: str,
    *,
    passthrough_limit: int = 30_000,
    handoff_threshold_ratio: float = 0.85,
    reserved_output_tokens: int = 2_048,
    default_context_window: int = 128_000,
) -> BudgetEvaluation:
    """Check whether a payload fits in <30k passthrough and stays below the handoff limit."""
    prompt_tokens = count_message_tokens(messages, model)
    context_window = get_context_window(model, default_window=default_context_window)
    usable_window = max(1_024, context_window - max(0, reserved_output_tokens))
    handoff_ceiling_tokens = int(usable_window * handoff_threshold_ratio)

    return BudgetEvaluation(
        prompt_tokens=prompt_tokens,
        context_window=context_window,
        handoff_ceiling_tokens=handoff_ceiling_tokens,
        within_passthrough_limit=prompt_tokens <= passthrough_limit,
        exceeds_handoff_threshold=prompt_tokens >= handoff_ceiling_tokens,
    )
