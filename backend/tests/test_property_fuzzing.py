from __future__ import annotations

import random
import string

from api.key_vault import mask_secret_key
from orchestrator.handoff import BlockHandoffManager
from orchestrator.models import LimitReason
from orchestrator.router import humanize_provider_error
from orchestrator.tokens import count_message_tokens, evaluate_budget

FUZZ_ALPHABET = (
    string.ascii_letters
    + string.digits
    + string.punctuation
    + " \t\n"
    + "🚀🔥✅—日本語Cafééñ"
)


def _rand_text(rng: random.Random, min_len: int = 0, max_len: int = 160) -> str:
    n = rng.randint(min_len, max_len)
    return "".join(rng.choice(FUZZ_ALPHABET) for _ in range(n))


def test_fuzz_secret_masking_never_exposes_raw_secret():
    rng = random.Random(20261124)
    for _ in range(250):
        raw = _rand_text(rng, 1, 80)
        trimmed = raw.strip()
        masked = mask_secret_key(raw)
        if not trimmed:
            assert masked == ""
        else:
            # The full raw secret must NEVER appear verbatim in masked output
            assert trimmed not in masked
            assert "••••" in masked


def test_fuzz_overlap_stitching_invariants():
    rng = random.Random(20261125)
    for _ in range(250):
        base = _rand_text(rng, 0, 200)
        suffix_len = rng.randint(0, min(len(base), 80))
        extra = _rand_text(rng, 0, 120)
        continuation = (base[-suffix_len:] if suffix_len > 0 else "") + extra

        merged, trimmed, overlap = BlockHandoffManager.stitch_continuation(base, continuation)
        assert merged == base + trimmed
        assert overlap >= 0
        assert overlap <= min(len(base), len(continuation), 300)
        if overlap > 0:
            assert base.endswith(continuation[:overlap])
        assert merged.startswith(base)
        assert merged.endswith(extra)


def test_fuzz_token_estimation_and_budget_evaluation_never_crash():
    rng = random.Random(20261126)
    models = [
        "gemini/gemini-3.8-flash",
        "openai/gpt-4o",
        "openrouter/auto",
        "ollama/qwen2.5-coder",
        "unknown/custom-model-v99",
    ]
    for _ in range(120):
        model = rng.choice(models)
        msg_count = rng.randint(0, 6)
        messages = [
            {"role": rng.choice(["user", "assistant", "system"]), "content": _rand_text(rng, 0, 250)}
            for _ in range(msg_count)
        ]
        toks = count_message_tokens(messages, model)
        assert isinstance(toks, int)
        assert toks >= 0
        if msg_count == 0:
            assert toks == 0

        passthrough_limit = rng.randint(100, 50_000)
        budget = evaluate_budget(
            messages,
            model,
            passthrough_limit=passthrough_limit,
            handoff_threshold_ratio=rng.uniform(0.5, 0.95),
            reserved_output_tokens=rng.randint(0, 4096),
            default_context_window=rng.randint(2048, 256_000),
        )
        assert budget.prompt_tokens == toks
        assert budget.handoff_ceiling_tokens > 0
        assert budget.within_passthrough_limit == (toks <= passthrough_limit)


def test_fuzz_error_humanizer_never_crashes_or_leaks_json():
    rng = random.Random(20261127)
    models = [
        "gemini/gemini-2.5-flash-image",
        "gemini/gemini-3.8-flash",
        "openrouter/auto",
        "openai/gpt-4o",
        "anthropic/claude-sonnet-4-5",
        "",
    ]
    reasons = [None, LimitReason.CONTEXT_THRESHOLD, LimitReason.RATE_OR_QUOTA_LIMIT, LimitReason.PROVIDER_ERROR]
    noisy_snippets = [
        '{"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "quotaId": "Q1", "quotaMetric": "M1"}}',
        "litellm.RateLimitError: retry in 42.5s",
        "401 Unauthorized invalid_api_key",
        "404 NotFoundError model does not exist",
        "",
    ]
    for _ in range(200):
        model = rng.choice(models)
        reason = rng.choice(reasons)
        raw = rng.choice(noisy_snippets) + " " + _rand_text(rng, 0, 120)
        friendly = humanize_provider_error(model, raw, limit_reason=reason)
        assert isinstance(friendly, str)
        assert 10 < len(friendly) < 240
        for forbidden in ("RESOURCE_EXHAUSTED", "quotaId", "quotaMetric", '{"error"'):
            assert forbidden not in friendly
