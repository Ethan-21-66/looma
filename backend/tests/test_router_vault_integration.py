from __future__ import annotations

import os

from fastapi.testclient import TestClient
from litellm.exceptions import AuthenticationError, RateLimitError

from api.app import create_app
from api.key_vault import AccountKeyVault, InMemorySecretBackend
from orchestrator.credentials import infer_provider_from_model, resolve_api_key_for_model
from orchestrator.ledger import LedgerStore
from orchestrator.models import LimitReason, SessionConfig
from orchestrator.router import WorkspaceRouter


class DummyResp:
    def __init__(self, text: str, completion_tokens: int = 15) -> None:
        self.choices = [type("C", (), {"message": type("M", (), {"content": text})()})()]
        self.usage = type("U", (), {"completion_tokens": completion_tokens})()


def test_infer_provider_and_resolve_key_without_mutating_env():
    assert infer_provider_from_model("gemini/gemini-2.5-flash") == "gemini"
    assert infer_provider_from_model("google/gemini-2.5-pro") == "gemini"
    assert infer_provider_from_model("openrouter/anthropic/claude-sonnet-4") == "openrouter"
    assert infer_provider_from_model("anthropic/claude-sonnet-4") == "anthropic"
    assert infer_provider_from_model("openai/gpt-4o") == "openai"
    assert infer_provider_from_model("groq/llama-3.3-70b-versatile") == "groq"
    assert infer_provider_from_model("xai/grok-2") == "xai"
    assert infer_provider_from_model("huggingface/meta-llama/Llama-3.3-70B") == "huggingface"
    assert infer_provider_from_model("hf/meta-llama/Llama-3.3-70B") == "huggingface"
    assert infer_provider_from_model("ollama/qwen2.5-coder") is None

    env_before = dict(os.environ)
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    vault.connect("AIzaSyTestGeminiKey1234567890")
    vault.connect("sk-or-v1-test-openrouter-key-9999")

    assert resolve_api_key_for_model("gemini/gemini-2.5-flash", vault) == "AIzaSyTestGeminiKey1234567890"
    assert (
        resolve_api_key_for_model("openrouter/anthropic/claude-sonnet-4", vault)
        == "sk-or-v1-test-openrouter-key-9999"
    )
    assert resolve_api_key_for_model("ollama/qwen2.5-coder", vault) is None
    assert dict(os.environ) == env_before


def test_send_turn_injects_vault_keys_and_skips_ollama(tmp_path, monkeypatch):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    vault.connect("AIzaSyGeminiKey000000001111")
    vault.connect("sk-or-v1-openrouter-key-2222")

    ledger = LedgerStore(tmp_path / "vault_send.sqlite3")
    router = WorkspaceRouter(ledger, key_vault=vault)

    seen_calls: list[tuple[str, str | None]] = []

    def fake_completion(model, messages, **kw):
        seen_calls.append((model, kw.get("api_key")))
        return DummyResp(f"ok:{model}")

    monkeypatch.setattr("litellm.completion", fake_completion)

    r_gem = router.send_turn("s-1", "Hi Gemini", "gemini/gemini-2.5-flash")
    assert r_gem.content == "ok:gemini/gemini-2.5-flash"

    r_or = router.send_turn("s-1", "Hi OpenRouter", "openrouter/anthropic/claude-sonnet-4")
    assert r_or.content == "ok:openrouter/anthropic/claude-sonnet-4"

    r_ol = router.send_turn("s-2", "Hi Local", "ollama/qwen2.5-coder")
    assert r_ol.content == "ok:ollama/qwen2.5-coder"

    assert seen_calls == [
        ("gemini/gemini-2.5-flash", "AIzaSyGeminiKey000000001111"),
        ("openrouter/anthropic/claude-sonnet-4", "sk-or-v1-openrouter-key-2222"),
        ("ollama/qwen2.5-coder", None),
    ]
    ledger.close()


def test_stream_turn_injects_vault_key(tmp_path, monkeypatch):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    vault.connect("sk-or-v1-stream-secret-3333")

    ledger = LedgerStore(tmp_path / "vault_stream.sqlite3")
    router = WorkspaceRouter(ledger, key_vault=vault)

    captured_kwargs = {}

    def fake_stream(model, messages, **kw):
        captured_kwargs.update(kw)
        return iter(
            [
                {"choices": [{"delta": {"content": "Streamed "}}]},
                {"choices": [{"delta": {"content": "with key"}}]},
            ]
        )

    monkeypatch.setattr("litellm.completion", fake_stream)

    chunks = list(
        router.stream_turn("s-st", "Hello stream", "openrouter/openai/gpt-4o")
    )
    assert captured_kwargs.get("stream") is True
    assert captured_kwargs.get("api_key") == "sk-or-v1-stream-secret-3333"
    assert chunks[-1].done is True
    assert chunks[-1].result is not None
    assert chunks[-1].result.content == "Streamed with key"
    ledger.close()


def test_fallback_retry_resolves_fallback_provider_key(tmp_path, monkeypatch):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    vault.connect("sk-proj-openai-primary-4444")
    vault.connect("AIzaSyGeminiFallbackKey5555")

    cfg = SessionConfig(
        auto_switch_on_limit=True,
        fallback_models=["gemini/gemini-2.5-flash"],
    )
    ledger = LedgerStore(tmp_path / "vault_fallback.sqlite3")
    router = WorkspaceRouter(ledger, cfg, key_vault=vault)

    seen: list[tuple[str, str | None]] = []

    def fake_completion(model, messages, **kw):
        seen.append((model, kw.get("api_key")))
        if model == "openai/gpt-4o":
            raise RateLimitError(message="429 quota", llm_provider="openai", model=model)
        return DummyResp("Fallback succeeded")

    monkeypatch.setattr("litellm.completion", fake_completion)

    res = router.send_turn("s-fb", "Continue work", "openai/gpt-4o", multi_model_enabled=True)
    assert res.limit_reached is False
    assert res.model_used == "gemini/gemini-2.5-flash"
    assert res.fallback_from == "openai/gpt-4o"
    assert seen == [
        ("openai/gpt-4o", "sk-proj-openai-primary-4444"),
        ("gemini/gemini-2.5-flash", "AIzaSyGeminiFallbackKey5555"),
    ]
    ledger.close()


def test_authentication_error_returns_clean_guidance_and_fastapi_wiring(tmp_path, monkeypatch):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "vault_api_wire.sqlite3", key_vault=vault)

    seen_api_keys: list[str | None] = []

    def fake_completion(model, messages, **kw):
        seen_api_keys.append(kw.get("api_key"))
        if not kw.get("api_key"):
            raise AuthenticationError(
                message="Invalid API key", llm_provider="gemini", model=model
            )
        if kw.get("stream"):
            return iter([{"choices": [{"delta": {"content": "Authed stream"}}]}])
        return DummyResp("Authed turn")

    monkeypatch.setattr("litellm.completion", fake_completion)

    with TestClient(app) as client:
        # Before connecting key -> clean user-friendly auth pause, no raw stack trace
        unauth = client.post(
            "/api/sessions/s-auth/turns",
            json={"prompt": "Hello", "model": "gemini/gemini-2.5-flash"},
        )
        assert unauth.status_code == 200
        udata = unauth.json()
        assert udata["limit_reached"] is True
        assert udata["limit_reason"] == LimitReason.PROVIDER_ERROR.value
        assert "Connect gemini in Accounts" in udata["reason"]
        assert "connect_account:gemini" in udata["suggested_actions"]
        assert "use_local_ollama" in udata["suggested_actions"]

        # Connect key via /accounts/connect -> subsequent REST & SSE calls receive the vault key
        secret = "AIzaSyLiveFastApiKey66667777"
        conn = client.post("/accounts/connect", json={"api_key": secret})
        assert conn.status_code == 200
        assert secret not in conn.text

        ok_turn = client.post(
            "/api/sessions/s-auth/turns",
            json={"prompt": "Hello again", "model": "gemini/gemini-2.5-flash"},
        )
        assert ok_turn.status_code == 200
        assert ok_turn.json()["content"] == "Authed turn"
        assert secret not in ok_turn.text

        ok_stream = client.post(
            "/api/sessions/s-auth/turns/stream",
            json={"prompt": "Stream now", "model": "gemini/gemini-2.5-flash"},
        )
        assert ok_stream.status_code == 200
        assert "Authed stream" in ok_stream.text
        assert secret not in ok_stream.text

    assert seen_api_keys == [None, secret, secret]
