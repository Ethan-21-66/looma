from __future__ import annotations

from fastapi.testclient import TestClient

from api.app import create_app
from api.key_vault import AccountKeyVault, InMemorySecretBackend
import api.routes_models as routes_models


def test_models_endpoint_reflects_connected_and_disconnected_providers(tmp_path, monkeypatch):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "models_test.sqlite3", key_vault=vault)

    # Keep test offline & deterministic: disable live cloud HTTP probe and simulate no Ollama
    monkeypatch.setattr(routes_models, "_probe_live_cloud_models", lambda pid, key, **kw: None)
    monkeypatch.setattr(routes_models, "_probe_ollama_models", lambda **kw: (False, []))

    with TestClient(app) as client:
        # Initially no providers connected -> empty list
        r0 = client.get("/models")
        assert r0.status_code == 200
        assert r0.json()["models"] == []
        assert r0.json()["ollama_available"] is False

        # Connect Google/Gemini and OpenRouter keys
        gem_key = "AIzaSySecretGeminiModelsTest12345"
        or_key = "sk-or-v1-secret-openrouter-models-6789"
        assert client.post("/accounts/connect", json={"api_key": gem_key}).status_code == 200
        assert client.post("/accounts/connect", json={"api_key": or_key}).status_code == 200

        r1 = client.get("/models")
        assert r1.status_code == 200
        assert gem_key not in r1.text
        assert or_key not in r1.text

        models = r1.json()["models"]
        ids = {m["id"] for m in models}
        assert "gemini/gemini-3.8-flash" in ids
        assert "gemini/gemini-3.1-pro-preview" in ids
        assert "gemini/gemini-2.5-flash-image" in ids
        assert "openrouter/auto" in ids
        assert "openrouter/anthropic/claude-sonnet-4.5" in ids
        assert all(m["connected"] is True and m["provider"] and m["label"] for m in models)

        # Disconnect Google -> Gemini models disappear while OpenRouter remains
        assert client.delete("/accounts/google").status_code == 200
        r2 = client.get("/models")
        ids_after = {m["id"] for m in r2.json()["models"]}
        assert not any(mid.startswith("gemini/") for mid in ids_after)
        assert "openrouter/auto" in ids_after


def test_models_endpoint_includes_ollama_when_running_and_handles_offline(tmp_path, monkeypatch):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "models_ollama.sqlite3", key_vault=vault)

    monkeypatch.setattr(routes_models, "_probe_live_cloud_models", lambda pid, key, **kw: None)

    class FakeHttpResp:
        def __init__(self, status_code: int, data: dict) -> None:
            self.status_code = status_code
            self._data = data

        def json(self) -> dict:
            return self._data

    monkeypatch.setattr(
        routes_models.httpx,
        "get",
        lambda url, **kw: FakeHttpResp(
            200,
            {"models": [{"name": "qwen2.5-coder:latest"}, {"name": "llama3.2:latest"}]},
        ),
    )

    with TestClient(app) as client:
        r_ok = client.get("/models")
        assert r_ok.status_code == 200
        data = r_ok.json()
        assert data["ollama_available"] is True
        ids = {m["id"] for m in data["models"]}
        assert "ollama/qwen2.5-coder:latest" in ids
        assert "ollama/llama3.2:latest" in ids

        # Now simulate Ollama unreachable -> fails gracefully
        def raise_conn_error(url, **kw):
            raise ConnectionError("Ollama not running")

        monkeypatch.setattr(routes_models.httpx, "get", raise_conn_error)
        r_off = client.get("/models")
        assert r_off.status_code == 200
        assert r_off.json()["ollama_available"] is False
        assert r_off.json()["models"] == []
