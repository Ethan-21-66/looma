from __future__ import annotations

import logging
import sqlite3
import uuid

from fastapi.testclient import TestClient

from api.app import create_app
from api.runtime import load_api_settings


def _sample_messages(count: int = 8) -> list[dict[str, str]]:
    msgs: list[dict[str, str]] = []
    for idx in range(count):
        role = "user" if idx % 2 == 0 else "assistant"
        msgs.append(
            {
                "role": role,
                "content": (
                    f"Turn {idx + 1}: Implementing module backend/api/routes_bridge.py "
                    f"with deterministic context compression, token accounting, and strict "
                    f"stateless guarantees across serverless invocations. " * 3
                ).strip(),
            }
        )
    return msgs


def test_service_auth_enforcement_and_health_bypass(tmp_path, monkeypatch):
    monkeypatch.setenv("LOOMA_BACKEND_SHARED_SECRET", "super-secret-token")
    monkeypatch.delenv("VERCEL", raising=False)

    app = create_app(db_path=tmp_path / "auth.sqlite3")
    with TestClient(app) as client:
        # /health is always accessible without a service token
        health_resp = client.get("/health")
        assert health_resp.status_code == 200
        assert health_resp.json()["status"] == "ok"
        assert uuid.UUID(health_resp.headers["X-Request-Id"])

        # OPTIONS preflight is always allowed without auth
        opt_resp = client.options(
            "/api/bridge/status",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert opt_resp.status_code == 200
        assert "X-Request-Id" in opt_resp.headers

        # Protected endpoints reject missing or wrong tokens
        for path in ("/api/bridge/status", "/api/sessions", "/test-ui"):
            missing = client.get(path, headers={"X-Request-Id": "req-missing-1"})
            assert missing.status_code == 401
            assert missing.json() == {"detail": "Invalid or missing service token"}
            assert missing.headers["X-Request-Id"] == "req-missing-1"

            wrong = client.get(
                path,
                headers={
                    "X-Looma-Service-Token": "wrong-token",
                    "X-Request-Id": "req-wrong-1",
                },
            )
            assert wrong.status_code == 401
            assert wrong.json() == {"detail": "Invalid or missing service token"}
            assert wrong.headers["X-Request-Id"] == "req-wrong-1"

        # Valid token succeeds and echoes X-Request-Id
        headers = {
            "X-Looma-Service-Token": "super-secret-token",
            "X-Request-Id": "req-valid-200",
        }
        status_resp = client.get("/api/bridge/status", headers=headers)
        assert status_resp.status_code == 200
        assert status_resp.headers["X-Request-Id"] == "req-valid-200"
        assert status_resp.json() == {
            "status": "ok",
            "service": "looma-backend",
            "version": "0.4.0",
            "auth_enabled": True,
            "vercel_mode": False,
            "capabilities": ["span_compression", "artifact_slicing", "handoff"],
        }

        sessions_resp = client.get("/api/sessions", headers=headers)
        assert sessions_resp.status_code == 200
        assert sessions_resp.headers["X-Request-Id"] == "req-valid-200"


def test_request_id_generated_when_absent_or_invalid(tmp_path, monkeypatch):
    monkeypatch.delenv("LOOMA_BACKEND_SHARED_SECRET", raising=False)
    app = create_app(db_path=tmp_path / "reqid.sqlite3")

    with TestClient(app) as client:
        r_absent = client.get("/api/bridge/status")
        assert r_absent.status_code == 200
        assert uuid.UUID(r_absent.headers["X-Request-Id"]).version == 4

        r_invalid = client.get("/api/bridge/status", headers={"X-Request-Id": "bad id with spaces!"})
        assert r_invalid.status_code == 200
        generated = r_invalid.headers["X-Request-Id"]
        assert generated != "bad id with spaces!"
        assert uuid.UUID(generated).version == 4

        r_valid = client.get("/api/bridge/status", headers={"X-Request-Id": "trace-abc_123.xyz"})
        assert r_valid.status_code == 200
        assert r_valid.headers["X-Request-Id"] == "trace-abc_123.xyz"


def test_vercel_without_secret_logs_warning_and_loads_flags(tmp_path, monkeypatch, caplog):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("LOOMA_BACKEND_SHARED_SECRET", raising=False)

    settings = load_api_settings()
    assert settings.is_vercel is True
    assert settings.service_secret is None

    with caplog.at_level(logging.WARNING):
        app = create_app(db_path=tmp_path / "vercel_warn.sqlite3", settings=settings)

    assert any("LOOMA_BACKEND_SHARED_SECRET" in rec.message for rec in caplog.records)

    with TestClient(app) as client:
        resp = client.get("/api/bridge/status")
        assert resp.status_code == 200
        assert resp.json()["auth_enabled"] is False
        assert resp.json()["vercel_mode"] is True


def test_bridge_compress_deterministic_stateless_and_validation(tmp_path, monkeypatch):
    monkeypatch.setenv("LOOMA_BACKEND_SHARED_SECRET", "bridge-secret")
    db_file = tmp_path / "stateless_check.sqlite3"
    app = create_app(db_path=db_file)
    auth_headers = {"X-Looma-Service-Token": "bridge-secret"}

    with TestClient(app) as client:
        payload = {
            "messages": _sample_messages(8),
            "max_tokens": 300,
            "keep_recent": 4,
            "model": "gpt-4o-mini",
        }
        r1 = client.post("/api/bridge/compress", json=payload, headers=auth_headers)
        r2 = client.post("/api/bridge/compress", json=payload, headers=auth_headers)

        assert r1.status_code == 200
        assert r2.status_code == 200
        d1 = r1.json()
        d2 = r2.json()
        assert d1 == d2
        assert set(d1.keys()) == {"summary", "originalTokens", "compressedTokens", "keptRecent"}
        assert d1["keptRecent"] == 4
        assert d1["summary"].startswith("- ")
        assert d1["compressedTokens"] < d1["originalTokens"]

        # keep_recent=0 compresses all messages
        r_all = client.post(
            "/api/bridge/compress",
            json={"messages": _sample_messages(6), "keep_recent": 0, "max_tokens": 256},
            headers=auth_headers,
        )
        assert r_all.status_code == 200
        d_all = r_all.json()
        assert d_all["keptRecent"] == 0
        assert d_all["summary"] != ""
        assert d_all["compressedTokens"] <= 256

        # When older is empty (len(messages) <= keep_recent), summary is ""
        r_short = client.post(
            "/api/bridge/compress",
            json={"messages": _sample_messages(2), "keep_recent": 4},
            headers=auth_headers,
        )
        assert r_short.status_code == 200
        d_short = r_short.json()
        assert d_short["summary"] == ""
        assert d_short["keptRecent"] == 2
        assert d_short["compressedTokens"] == d_short["originalTokens"]

        # Validation failures -> 422
        assert client.post("/api/bridge/compress", json={"messages": []}, headers=auth_headers).status_code == 422
        assert (
            client.post(
                "/api/bridge/compress",
                json={"messages": [{"role": "tool", "content": "hi"}]},
                headers=auth_headers,
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/bridge/compress",
                json={"messages": [{"role": "user", "content": ""}]},
                headers=auth_headers,
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/bridge/compress",
                json={"messages": [{"role": "user", "content": "hi"}], "max_tokens": 64},
                headers=auth_headers,
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/bridge/compress",
                json={"messages": [{"role": "user", "content": "hi"}], "keep_recent": 25},
                headers=auth_headers,
            ).status_code
            == 422
        )

    # Confirm /api/bridge/compress did not create any SQLite rows in any table
    with sqlite3.connect(db_file) as conn:
        tables = [
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
            ).fetchall()
        ]
        assert tables
        for table in tables:
            row_count = conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            assert row_count == 0
