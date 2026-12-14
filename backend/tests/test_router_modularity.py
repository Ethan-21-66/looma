from __future__ import annotations

import importlib
import json
from pathlib import Path
from types import SimpleNamespace
import uuid

from fastapi.routing import APIRoute, APIWebSocketRoute
from fastapi.testclient import TestClient
import litellm

from api import serializers
from api.app import create_app
from api.key_vault import AccountKeyVault, InMemorySecretBackend
from api.routes_artifacts import create_artifacts_router
from api.routes_sessions import create_sessions_router
from api.routes_turns import create_turns_router
from api.runtime import ApiSettings, load_api_settings, resolve_storage_mode, resolve_vault_mode


def _iter_mounted_routes(routes):
    for route in routes:
        yield route
        original_router = getattr(route, "original_router", None)
        if original_router is not None:
            yield from _iter_mounted_routes(original_router.routes)


def test_app_reexports_serializer_helpers():
    app_module = importlib.import_module("api.app")
    for name in (
        "ORDERED_PROVIDER_PREFIXES",
        "PROVIDER_LABELS",
        "_mask_key",
        "detect_provider_key",
        "_cfg_to_schema",
        "_schema_to_cfg",
        "_event_to_schema",
        "_block_to_schema",
        "_turn_to_schema",
        "_sse_event",
    ):
        assert getattr(app_module, name) is getattr(serializers, name)


def test_all_modular_routers_are_mounted_with_dual_aliases(tmp_path):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "mounted_routes.sqlite3", key_vault=vault)

    http_routes: set[tuple[str, str]] = set()
    ws_routes: set[str] = set()
    for route in _iter_mounted_routes(app.routes):
        if isinstance(route, APIRoute):
            for method in route.methods:
                http_routes.add((method, route.path))
        elif isinstance(route, APIWebSocketRoute):
            ws_routes.add(route.path)

    expected_http = {
        # Core / Accounts / Models
        ("GET", "/health"),
        ("GET", "/test-ui"),
        ("POST", "/api/accounts/validate"),
        ("GET", "/accounts"),
        ("POST", "/accounts/connect"),
        ("DELETE", "/accounts/{provider}"),
        ("GET", "/models"),
        # Sessions router (including dual /sessions & /api/sessions aliases)
        ("GET", "/api/sessions"),
        ("POST", "/api/sessions"),
        ("GET", "/api/sessions/{session_id}"),
        ("PATCH", "/sessions/{session_id}"),
        ("PATCH", "/api/sessions/{session_id}"),
        ("DELETE", "/sessions/{session_id}"),
        ("DELETE", "/api/sessions/{session_id}"),
        ("GET", "/api/sessions/{session_id}/settings"),
        ("PATCH", "/api/sessions/{session_id}/settings"),
        ("POST", "/api/sessions/{session_id}/rules"),
        ("POST", "/api/sessions/{session_id}/specs"),
        # Turns router
        ("POST", "/api/sessions/{session_id}/turns"),
        ("POST", "/api/sessions/{session_id}/turns/stream"),
        ("POST", "/api/sessions/{session_id}/resume"),
        ("POST", "/api/sessions/{session_id}/compress"),
        # Artifacts router (including dual aliases)
        ("GET", "/api/sessions/{session_id}/blocks"),
        ("POST", "/api/sessions/{session_id}/blocks"),
        ("GET", "/api/sessions/{session_id}/blocks/{block_id}"),
        ("PUT", "/sessions/{session_id}/blocks/{block_id}"),
        ("PUT", "/api/sessions/{session_id}/blocks/{block_id}"),
        ("POST", "/sessions/{session_id}/blocks/{block_id}/refine"),
        ("POST", "/api/sessions/{session_id}/blocks/{block_id}/refine"),
        ("POST", "/sessions/{session_id}/artifacts/slice"),
        ("POST", "/api/sessions/{session_id}/artifacts/slice"),
        ("POST", "/api/sessions/{session_id}/blocks/{block_id}/slice"),
        ("POST", "/api/sessions/{session_id}/handoffs"),
    }

    missing = expected_http - http_routes
    assert not missing, f"Missing expected HTTP routes: {sorted(missing)}"
    assert "/ws/sessions/{session_id}" in ws_routes

    # Verify router factories are callable and return tagged APIRouters
    assert create_sessions_router(app.state.ledger).tags == ["sessions"]
    assert create_turns_router(app.state.ledger, app.state.router).tags == ["turns"]
    assert create_artifacts_router(app.state.ledger, app.state.router).tags == ["artifacts"]


def test_modular_routers_end_to_end_behavior(tmp_path, monkeypatch):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "modular_e2e.sqlite3", key_vault=vault)

    def fake_completion(**kwargs):
        msg = SimpleNamespace(content="Modular reply content")
        usage = SimpleNamespace(completion_tokens=6)
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=usage)

    monkeypatch.setattr(litellm, "completion", fake_completion)

    with TestClient(app) as client:
        # Sessions router + /api alias
        created = client.post(
            "/api/sessions",
            json={"session_id": "sess-mod", "title": "Original"},
        )
        assert created.status_code == 200
        assert created.json()["title"] == "Original"

        renamed = client.patch(
            "/api/sessions/sess-mod",
            json={"title": "Updated via API alias"},
        )
        assert renamed.status_code == 200
        assert renamed.json()["title"] == "Updated via API alias"

        assert client.post("/api/sessions/sess-mod/rules", json={"content": "Rule 1"}).status_code == 200
        assert client.post("/api/sessions/sess-mod/specs", json={"content": "Spec 1"}).status_code == 200

        # Turns router
        turn = client.post(
            "/api/sessions/sess-mod/turns",
            json={"prompt": "Say hello", "model": "gemini/gemini-3.8-flash"},
        )
        assert turn.status_code == 200
        assert turn.json()["content"] == "Modular reply content"

        # Artifacts router + /api aliases
        saved = client.post(
            "/api/sessions/sess-mod/blocks",
            json={"block_id": "blk-1", "title": "Draft", "content": "line 1\nline 2"},
        )
        assert saved.status_code == 200

        updated = client.put(
            "/api/sessions/sess-mod/blocks/blk-1",
            json={"content": "line 1\nline 2\nline 3"},
        )
        assert updated.status_code == 200
        assert "line 3" in updated.json()["content"]

        refined = client.post(
            "/api/sessions/sess-mod/blocks/blk-1/refine",
            json={"instruction": "Polish it", "model": "gemini/gemini-3.8-flash"},
        )
        assert refined.status_code == 200

        sliced = client.post(
            "/api/sessions/sess-mod/artifacts/slice",
            json={"filename": "notes.txt", "content": "alpha\nbeta\ngamma"},
        )
        assert sliced.status_code == 200
        assert sliced.json()["slice_count"] >= 1

        # Delete via /api alias
        deleted = client.delete("/api/sessions/sess-mod")
        assert deleted.status_code == 200
        assert deleted.json() == {"deleted": True, "session_id": "sess-mod"}


def test_health_diagnostics_modes_and_no_sensitive_leaks(tmp_path, monkeypatch):
    monkeypatch.delenv("VERCEL", raising=False)
    secret_key = "sk-or-v1-supersecret-never-leak-health-9999"

    # 1. Local SQLite + in-memory vault + non-Vercel
    # Use a relative path inside tmp_path so Linux CI (where tmp_path lives under /tmp)
    # still exercises the non-ephemeral local_sqlite classification cleanly.
    monkeypatch.chdir(tmp_path)
    local_db = Path("local_health_check.sqlite3")
    mem_vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    mem_vault.connect(secret_key)
    local_app = create_app(db_path=local_db, key_vault=mem_vault)

    with TestClient(local_app) as client:
        resp = client.get("/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"
        assert data["storage_mode"] == "local_sqlite"
        assert data["vault_mode"] == "in_memory"
        assert data["vercel_mode"] is False

        serialized = json.dumps(data)
        assert str(local_db) not in serialized
        assert ".sqlite3" not in serialized
        assert secret_key not in serialized
        assert "sk-or-v1-" not in serialized

    # 2. Ephemeral /tmp storage + keyring vault label + Vercel runtime
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("CONTINUUM_DB_PATH", raising=False)
    vercel_settings = load_api_settings()
    assert vercel_settings.vercel_mode is True
    assert resolve_storage_mode(vercel_settings.db_path) == "ephemeral_tmp"

    tmp_db_path = f"/tmp/continuum_health_{uuid.uuid4().hex[:8]}.sqlite3"
    keyring_labeled_vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="keyring")
    vercel_app = create_app(
        db_path=tmp_db_path,
        settings=ApiSettings(db_path=tmp_db_path, vercel_mode=True),
        key_vault=keyring_labeled_vault,
    )
    try:
        with TestClient(vercel_app) as client:
            resp = client.get("/health")
            assert resp.status_code == 200
            data = resp.json()
            assert data["status"] == "ok"
            assert data["storage_mode"] == "ephemeral_tmp"
            assert data["vault_mode"] == "keyring"
            assert data["vercel_mode"] is True

            serialized = json.dumps(data)
            assert "/tmp" not in serialized
            assert tmp_db_path not in serialized
            assert ".sqlite3" not in serialized
    finally:
        # Clean up temporary SQLite file in /tmp
        Path(tmp_db_path).unlink(missing_ok=True)


def test_runtime_mode_helpers():
    assert resolve_storage_mode("/tmp/workspace_ledger.sqlite3") == "ephemeral_tmp"
    assert resolve_storage_mode("/private/tmp/workspace_ledger.sqlite3") == "ephemeral_tmp"
    assert resolve_storage_mode("/tmp/../var/data.sqlite3") == "local_sqlite"
    assert resolve_storage_mode("workspace_ledger.sqlite3") == "local_sqlite"

    assert resolve_vault_mode("keyring") == "keyring"
    assert resolve_vault_mode("KeyringBackend") == "keyring"
    assert resolve_vault_mode("memory") == "in_memory"
    assert resolve_vault_mode("InMemorySecretBackend") == "in_memory"
