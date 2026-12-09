from __future__ import annotations

import base64
from types import SimpleNamespace

import litellm
from litellm.exceptions import NotFoundError, RateLimitError
import pytest

from api.key_vault import (
    ORDERED_PROVIDER_PREFIXES,
    AccountKeyVault,
    InMemorySecretBackend,
)
from orchestrator.artifacts import ArtifactManager
from orchestrator.credentials import infer_provider_from_model, resolve_api_key_for_model
from orchestrator.handoff import BlockHandoffManager
from orchestrator.ledger import LedgerStore
from orchestrator.models import BlockStatus, LimitReason, SessionConfig
from orchestrator.router import (
    WorkspaceRouter,
    humanize_provider_error,
    is_image_generation_prompt,
    select_image_model_for,
)

TINY_PNG_B64 = base64.b64encode(
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc`\x00\x00"
    b"\x00\x02\x00\x01\xe2!\xbc3\x00\x00\x00\x00IEND\xaeB`\x82"
).decode("ascii")


# ---------------------------------------------------------------------------
# 1. AccountKeyVault & Provider Prefix Detection Matrix
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("prefix,expected_provider,_label", ORDERED_PROVIDER_PREFIXES)
@pytest.mark.parametrize("pad", ["", "  ", "\n\t "])
def test_vault_all_ordered_prefixes_and_whitespace_padding(prefix, expected_provider, _label, pad):
    vault = AccountKeyVault(InMemorySecretBackend())
    sample = f"{pad}{prefix}sample0000111122223333{pad}"
    trimmed = sample.strip()

    detection = vault.detect_provider(sample)
    assert detection.provider_id == expected_provider
    assert detection.matched_prefix == prefix
    assert detection.custom_format is False
    assert trimmed not in detection.masked_key

    rec = vault.connect(sample)
    assert rec.status == "Connected"
    assert rec.provider_id == expected_provider
    assert rec.masked_key is not None
    assert trimmed not in rec.masked_key
    assert vault.get_secret_internal(expected_provider) == trimmed


@pytest.mark.parametrize(
    "raw_key,override_provider,should_succeed",
    [
        ("custom-unrecognized-token-123456", "openai", True),
        ("custom-unrecognized-token-123456", None, False),
        ("", "openai", False),
        ("   ", None, False),
        ("\t\n ", "google", False),
    ],
)
def test_vault_custom_and_empty_key_matrix(raw_key, override_provider, should_succeed):
    vault = AccountKeyVault(InMemorySecretBackend())
    if should_succeed:
        rec = vault.connect(raw_key, provider_id=override_provider)
        assert rec.status == "Connected"
        assert rec.provider_id == override_provider
        assert rec.custom_format is True
        assert raw_key.strip() not in (rec.masked_key or "")
    else:
        with pytest.raises(ValueError):
            vault.connect(raw_key, provider_id=override_provider)


@pytest.mark.parametrize(
    "model,expected_provider",
    [
        ("gemini/gemini-3.8-flash", "gemini"),
        ("google/gemini-3.1-pro-preview", "gemini"),
        ("openrouter/auto", "openrouter"),
        ("anthropic/claude-sonnet-4-5", "anthropic"),
        ("openai/gpt-4o", "openai"),
        ("groq/llama-3.3-70b-versatile", "groq"),
        ("xai/grok-3-mini", "xai"),
        ("huggingface/meta-llama/Llama-3.3-70B-Instruct", "huggingface"),
        ("ollama/qwen2.5-coder", None),
        ("", None),
    ],
)
def test_infer_provider_and_resolve_key_matrix(model, expected_provider):
    assert infer_provider_from_model(model) == expected_provider
    vault = AccountKeyVault(InMemorySecretBackend())
    google_prefix = next(p for p, pid, _ in ORDERED_PROVIDER_PREFIXES if pid == "google")
    or_prefix = next(p for p, pid, _ in ORDERED_PROVIDER_PREFIXES if pid == "openrouter")
    gem_k = f"{google_prefix}matrix000111222333"
    or_k = f"{or_prefix}matrix000111222333"
    vault.connect(gem_k, provider_id="google")
    vault.connect(or_k, provider_id="openrouter")

    resolved = resolve_api_key_for_model(model, vault)
    if expected_provider == "gemini":
        assert resolved == gem_k
    elif expected_provider == "openrouter":
        assert resolved == or_k
    else:
        assert resolved is None


# ---------------------------------------------------------------------------
# 2. ArtifactManager Parameter Matrix
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    "filename,content,mime_type,is_img",
    [
        ("empty.txt", "", None, False),
        ("one_liner.py", "print('hello world')", None, False),
        ("massive_log.log", "\n".join(f"line {i}: event ok" for i in range(3000)), None, False),
        ("unicode_notes.md", "# 🚀 Launch Spec — 日本語 & Café\n✅ Ready! 🔥", None, False),
        ("IMG_1455.JPG", "\ufffd\ufffd\x00\x10JFIF\x00Exif\ufffd", "image/jpeg", True),
        ("diagram.png", "\x89PNG\r\n\x1a\n\ufffd\x00\x00", "image/png", True),
    ],
)
def test_artifact_manager_ingest_and_slice_matrix(tmp_path, filename, content, mime_type, is_img):
    ledger = LedgerStore(str(tmp_path / "art.db"))
    ledger.ensure_session("s-art")
    mgr = ArtifactManager(ledger)

    data_url = f"data:{mime_type};base64,{TINY_PNG_B64}" if is_img else None
    block, slices, est_tokens = mgr.ingest_and_slice_artifact(
        "s-art",
        filename,
        content,
        max_lines_per_slice=120,
        max_tokens_per_slice=600,
        mime_type=mime_type,
        image_data_url=data_url,
        image_width=1920 if is_img else None,
        image_height=1080 if is_img else None,
        file_size_bytes=204800 if is_img else None,
    )

    assert block.title == filename
    assert est_tokens >= 0
    assert len(slices) >= 1
    if is_img:
        assert block.image_data_url == data_url
        assert "\ufffd" not in block.content
        assert "JFIF" not in block.content
        assert "Exif" not in block.content
    else:
        assert block.image_data_url is None


# ---------------------------------------------------------------------------
# 3. LedgerStore & BlockHandoffManager Parameter Matrix
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("status", [BlockStatus.DRAFT, BlockStatus.PARTIAL, BlockStatus.COMMITTED])
def test_ledger_session_lifecycle_and_block_statuses(tmp_path, status):
    ledger = LedgerStore(str(tmp_path / "ledger.db"))
    ledger.ensure_session("sess-life")
    assert ledger.rename_session("sess-life", "Renamed Workspace") == "Renamed Workspace"
    assert ledger.get_session_title("sess-life") == "Renamed Workspace"

    mgr = ArtifactManager(ledger)
    blk = mgr.save_block("sess-life", "blk-1", "Spec", "Initial content", status=status)
    fetched = ledger.get_block("sess-life", "blk-1")
    assert fetched is not None
    assert fetched.status == status
    assert blk.tail_anchor == "Initial content"

    assert ledger.delete_session("sess-life") is True
    assert ledger.get_session_config("sess-life") is None
    assert ledger.get_block("sess-life", "blk-1") is None


@pytest.mark.parametrize(
    "existing,continuation,expected_merged,expected_overlap",
    [
        ("def add(a, b):\n    return ", "return a + b", "def add(a, b):\n    return a + b", 7),
        ("Hello world, this is a test", "this is a test of stitching!", "Hello world, this is a test of stitching!", 14),
        ("Exact end.", "No overlap here.", "Exact end.No overlap here.", 0),
        ("", "Starting from empty.", "Starting from empty.", 0),
        ("Only existing.", "", "Only existing.", 0),
        ("abcde", "abcde", "abcde", 5),
    ],
)
def test_handoff_stitch_continuation_matrix(existing, continuation, expected_merged, expected_overlap):
    merged, trimmed, overlap = BlockHandoffManager.stitch_continuation(existing, continuation)
    assert merged == expected_merged
    assert overlap == expected_overlap
    assert existing + trimmed == merged


# ---------------------------------------------------------------------------
# 4. WorkspaceRouter Routing, Failover & Friendly Error Matrix
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    "multi_model,prompt_len,expected_used_layer",
    [
        (False, 50, False),
        (True, 50, True),
    ],
)
def test_router_passthrough_vs_orchestrated_matrix(tmp_path, monkeypatch, multi_model, prompt_len, expected_used_layer):
    ledger = LedgerStore(str(tmp_path / "route.db"))
    router = WorkspaceRouter(ledger=ledger)

    def fake_completion(**kwargs):
        msg = SimpleNamespace(content="ok reply")
        usage = SimpleNamespace(completion_tokens=10)
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=usage)

    monkeypatch.setattr(litellm, "completion", fake_completion)
    res = router.send_turn(
        f"s-route-{multi_model}",
        "x" * prompt_len,
        "openai/gpt-4o",
        multi_model_enabled=multi_model,
    )
    assert res.used_layer is expected_used_layer
    assert res.content == "ok reply"


@pytest.mark.parametrize(
    "exc_factory",
    [
        lambda: RateLimitError("RESOURCE_EXHAUSTED 429 quotaId=GenerateRequestsPerDay", llm_provider="gemini", model="gemini/gemini-3.8-flash"),
        lambda: NotFoundError("404 model not found", llm_provider="gemini", model="gemini/gemini-3.8-flash"),
        lambda: RuntimeError("503 upstream overloaded"),
    ],
)
def test_router_failover_across_fallback_models_matrix(tmp_path, monkeypatch, exc_factory):
    ledger = LedgerStore(str(tmp_path / "failover.db"))
    cfg = SessionConfig(
        auto_switch_on_limit=True,
        fallback_models=["openrouter/auto"],
    )
    router = WorkspaceRouter(ledger=ledger, default_config=cfg)
    seen: list[str] = []

    def fake_completion(**kwargs):
        seen.append(kwargs["model"])
        if kwargs["model"] == "gemini/gemini-3.8-flash":
            raise exc_factory()
        msg = SimpleNamespace(content="recovered on openrouter")
        usage = SimpleNamespace(completion_tokens=12)
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=usage)

    monkeypatch.setattr(litellm, "completion", fake_completion)
    res = router.send_turn(
        "s-failover",
        "Summarize the deployment plan",
        "gemini/gemini-3.8-flash",
        multi_model_enabled=True,
        config=cfg,
    )
    assert seen == ["gemini/gemini-3.8-flash", "openrouter/auto"]
    assert res.limit_reached is False
    assert res.model_used == "openrouter/auto"
    assert res.content == "recovered on openrouter"


@pytest.mark.parametrize(
    "model,raw_error,limit_reason,expected_substring",
    [
        (
            "gemini/gemini-2.5-flash-image",
            'litellm.RateLimitError: {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "details": [{"quotaId": "GenerateRequestsPerMinute", "quotaMetric": "generate_content"}]}}',
            LimitReason.RATE_OR_QUOTA_LIMIT,
            "Gemini image limit reached",
        ),
        (
            "gemini/gemini-3.8-flash",
            "429 RESOURCE_EXHAUSTED quota exceeded retry in 54s",
            LimitReason.RATE_OR_QUOTA_LIMIT,
            "Daily/minute limit reached",
        ),
        (
            "openai/gpt-4o",
            "Context reached 120000 tokens",
            LimitReason.CONTEXT_THRESHOLD,
            "Context limit reached",
        ),
        (
            "anthropic/claude-sonnet-4-5",
            "401 Unauthorized invalid_api_key",
            LimitReason.PROVIDER_ERROR,
            "Authentication needed",
        ),
        (
            "gemini/unknown-model",
            "litellm.NotFoundError: 404 model does not exist",
            LimitReason.PROVIDER_ERROR,
            "currently unavailable",
        ),
    ],
)
def test_humanize_provider_error_never_leaks_raw_json(model, raw_error, limit_reason, expected_substring):
    friendly = humanize_provider_error(model, raw_error, limit_reason=limit_reason)
    assert expected_substring in friendly
    for forbidden in ("RESOURCE_EXHAUSTED", "quotaId", "quotaMetric", "litellm.RateLimitError", '{"error"'):
        assert forbidden not in friendly
    assert len(friendly) < 220


@pytest.mark.parametrize(
    "prompt,has_img,expected",
    [
        ("Generate an image of a sunset", False, True),
        ("make a it in landscape for my macbook", True, True),
        ("make a it in landscape for my macbook", False, False),
        ("Explain how Python asyncio works", True, False),
        ("", True, False),
    ],
)
def test_image_prompt_and_openrouter_selection_matrix(prompt, has_img, expected):
    assert is_image_generation_prompt(prompt, has_attached_images=has_img) is expected
    assert select_image_model_for("openrouter/auto") == "openrouter/google/gemini-2.5-flash-image-preview"
    # Text-only models like Claude must never be returned for image generation
    assert select_image_model_for("anthropic/claude-sonnet-4-5") == "gemini/gemini-2.5-flash-image"
