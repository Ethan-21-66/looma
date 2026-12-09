from __future__ import annotations

import json

from fastapi.testclient import TestClient
from litellm.exceptions import RateLimitError

from api.app import create_app


class DummyResp:
    def __init__(self, text: str, completion_tokens: int = 16) -> None:
        self.choices = [type("C", (), {"message": type("M", (), {"content": text})()})()]
        self.usage = type("U", (), {"completion_tokens": completion_tokens})()


def _make_rate_limit(model: str) -> RateLimitError:
    return RateLimitError(message=f"429 rate limit on {model}", llm_provider="test", model=model)


def _parse_sse(raw_text: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in raw_text.strip().split("\n\n"):
        if not block.strip():
            continue
        ev_name = "message"
        data_str = "{}"
        for line in block.splitlines():
            if line.startswith("event: "):
                ev_name = line[7:].strip()
            elif line.startswith("data: "):
                data_str = line[6:].strip()
        events.append((ev_name, json.loads(data_str)))
    return events


def test_cors_and_test_ui_and_settings_defaults(tmp_path):
    app = create_app(db_path=tmp_path / "api_cors.sqlite3")
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        ui_resp = client.get("/test-ui")
        assert ui_resp.status_code == 200
        assert "Continuum Test UI" in ui_resp.text

        dev_pairs = (("localhost", 3000), ("127.0.0.1", 5173), ("localhost", 8501))
        for host, port in dev_pairs:
            origin = f"http://{host}:{port}"
            preflight = client.options(
                "/api/sessions",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "POST",
                },
            )
            assert preflight.status_code == 200
            assert preflight.headers.get("access-control-allow-origin") == origin

        created = client.post("/api/sessions", json={"session_id": "s-cfg"}).json()
        assert created["settings"]["handoff_threshold_ratio"] == 0.85
        assert created["settings"]["passthrough_token_limit"] == 30_000
        assert created["settings"]["layer_mode"] == "auto"
        assert created["settings"]["auto_switch_on_limit"] is False

        patched = client.patch(
            "/api/sessions/s-cfg/settings",
            json={
                "handoff_threshold_ratio": 0.75,
                "passthrough_token_limit": 20_000,
                "layer_mode": "manual",
                "auto_switch_on_limit": True,
                "fallback_models": ["gemini/gemini-2.5-flash"],
            },
        ).json()
        assert patched["handoff_threshold_ratio"] == 0.75
        assert patched["passthrough_token_limit"] == 20_000
        assert patched["layer_mode"] == "manual"
        assert patched["auto_switch_on_limit"] is True
        assert patched["fallback_models"] == ["gemini/gemini-2.5-flash"]

        fetched = client.get("/api/sessions/s-cfg/settings").json()
        assert fetched == patched


def test_rest_rules_blocks_slices_compression_and_handoff(tmp_path, monkeypatch):
    app = create_app(db_path=tmp_path / "api_rest.sqlite3")
    monkeypatch.setattr(
        "litellm.completion",
        lambda model, messages, **kw: DummyResp(f"[{model}] ok"),
    )

    with TestClient(app) as client:
        client.post("/api/sessions", json={"session_id": "s-rest"})

        r1 = client.post("/api/sessions/s-rest/rules", json={"content": "Use JSON"}).json()
        r2 = client.post(
            "/api/sessions/s-rest/rules",
            json={"content": "Use Markdown", "supersedes_id": r1["event_id"]},
        ).json()
        assert r2["supersedes_id"] == r1["event_id"]

        sp = client.post("/api/sessions/s-rest/specs", json={"content": "REST v1 spec"}).json()
        assert sp["kind"] == "ACTIVE_SPEC"

        body = "\n".join(f"line {i}: code" for i in range(1, 21))
        blk = client.post(
            "/api/sessions/s-rest/blocks",
            json={
                "block_id": "b1",
                "title": "module.py",
                "content": body,
                "status": "PARTIAL",
                "model_used": "ollama/qwen2.5-coder",
            },
        ).json()
        assert blk["block_id"] == "b1"

        sl = client.post(
            "/api/sessions/s-rest/blocks/b1/slice",
            json={"start_line": 5, "end_line": 10},
        ).json()
        assert sl["start_line"] == 5
        assert sl["end_line"] == 10
        assert "[Artifact Slice: module.py (b1)" in sl["formatted"]

        for i in range(4):
            resp = client.post(
                "/api/sessions/s-rest/turns",
                json={
                    "prompt": f"Turn {i} prompt",
                    "model": "gemini/gemini-2.5-flash",
                    "multi_model_enabled": True,
                },
            )
            assert resp.status_code == 200

        comp = client.post(
            "/api/sessions/s-rest/compress",
            json={"model": "gemini/gemini-2.5-flash", "keep_recent_turns": 2, "min_span_turns": 4},
        ).json()
        assert comp["compressed"] is True
        assert comp["archived_count"] == 6

        ho = client.post(
            "/api/sessions/s-rest/handoffs",
            json={"block_id": "b1", "target_model": "gemini/gemini-2.5-pro", "mark_committed": True},
        ).json()
        assert ho["block"]["status"] == "COMMITTED"
        assert ho["model_used"] == "gemini/gemini-2.5-pro"

        sessions = client.get("/api/sessions").json()
        assert any(s["session_id"] == "s-rest" for s in sessions)


def test_sse_streaming_limit_pause_and_resume(tmp_path, monkeypatch):
    app = create_app(db_path=tmp_path / "api_sse.sqlite3")

    def fake_completion(model, messages, **kw):
        if kw.get("stream"):
            if model == "openai/gpt-4o":
                def interrupted():
                    yield {"choices": [{"delta": {"content": "Part 1 "}}]}
                    yield {"choices": [{"delta": {"content": "Part 2"}}]}
                    raise _make_rate_limit(model)

                return interrupted()
            return iter(
                [
                    {"choices": [{"delta": {"content": "Hello "}}]},
                    {"choices": [{"delta": {"content": "SSE!"}}]},
                ]
            )
        return DummyResp("Part 2 + finished cleanly", completion_tokens=10)

    monkeypatch.setattr("litellm.completion", fake_completion)

    with TestClient(app) as client:
        ok_resp = client.post(
            "/api/sessions/s-sse/turns/stream",
            json={"prompt": "Greet", "model": "gemini/gemini-2.5-flash"},
        )
        assert ok_resp.status_code == 200
        assert "text/event-stream" in ok_resp.headers["content-type"]
        evs = _parse_sse(ok_resp.text)
        deltas = [p["delta"] for name, p in evs if name == "delta"]
        assert deltas == ["Hello ", "SSE!"]
        done_payload = [p for name, p in evs if name == "done"][-1]
        assert done_payload["content"] == "Hello SSE!"

        pause_resp = client.post(
            "/api/sessions/s-sse/turns/stream",
            json={
                "prompt": "Write doc",
                "model": "openai/gpt-4o",
                "target_block_id": "blk-doc",
                "target_block_title": "Doc",
            },
        )
        evs2 = _parse_sse(pause_resp.text)
        pause_payload = [p for name, p in evs2 if name == "limit_pause"][-1]
        assert pause_payload["limit_reached"] is True
        assert pause_payload["limit_reason"] == "RATE_OR_QUOTA_LIMIT"
        assert pause_payload["partial_block_id"] == "blk-doc"

        resumed = client.post(
            "/api/sessions/s-sse/resume",
            json={
                "action": "handoff_block",
                "model": "gemini/gemini-2.5-pro",
                "block_id": "blk-doc",
            },
        ).json()
        assert resumed["action"] == "handoff_block"
        assert resumed["handoff"]["block"]["status"] == "COMMITTED"
        assert resumed["handoff"]["block"]["content"] == "Part 1 Part 2 + finished cleanly"


def test_websocket_streaming_and_switch_model_resume(tmp_path, monkeypatch):
    app = create_app(db_path=tmp_path / "api_ws.sqlite3")

    def fake_ws_completion(model, messages, **kw):
        if model == "openai/gpt-4o":
            def fail_stream():
                yield {"choices": [{"delta": {"content": "Draft..."}}]}
                raise _make_rate_limit(model)

            return fail_stream()
        return iter(
            [
                {"choices": [{"delta": {"content": "Resumed "}}]},
                {"choices": [{"delta": {"content": "via WS"}}]},
            ]
        )

    monkeypatch.setattr("litellm.completion", fake_ws_completion)

    with TestClient(app) as client:
        with client.websocket_connect("/ws/sessions/s-ws") as ws:
            ws.send_json({"type": "turn", "prompt": "Build plan", "model": "openai/gpt-4o"})
            f1 = ws.receive_json()
            assert f1["type"] == "delta"
            assert f1["delta"] == "Draft..."
            f2 = ws.receive_json()
            assert f2["type"] == "limit_pause"
            assert f2["limit_reached"] is True

            ws.send_json(
                {
                    "type": "resume",
                    "action": "switch_model",
                    "model": "gemini/gemini-2.5-flash",
                }
            )
            r1 = ws.receive_json()
            r2 = ws.receive_json()
            r3 = ws.receive_json()
            assert [r1["delta"], r2["delta"]] == ["Resumed ", "via WS"]
            assert r3["type"] == "done"
            assert r3["resumed_action"] == "switch_model"
            assert r3["content"] == "Resumed via WS"


def test_account_key_prefix_detection_and_custom_format(tmp_path):
    app = create_app(db_path=tmp_path / "api_accounts.sqlite3")
    with TestClient(app) as client:
        cases = [
            ("  sk-or-v1-abcdef1234567890  ", "openrouter", "sk-or-v1-"),
            ("sk-or-legacy-1234567890", "openrouter", "sk-or-"),
            ("sk-ant-api03-abcdef123456", "anthropic", "sk-ant-api03-"),
            ("sk-ant-sid01-abcdef123456", "anthropic", "sk-ant-sid01-"),
            ("sk-ant-other-123456", "anthropic", "sk-ant-"),
            ("  AIzaSyD9examplekey123456\n", "google", "AIza"),
            ("AQ.Ab8RN6exampletoken12345", "google", "AQ."),
            ("sk-proj-examplekey123456", "openai", "sk-proj-"),
            ("sk-svcacct-examplekey1234", "openai", "sk-svcacct-"),
            ("sk-admin-examplekey12345", "openai", "sk-admin-"),
            ("sk-standardlegacykey1234", "openai", "sk-"),
            ("gsk_groqexamplekey123456", "groq", "gsk_"),
            ("xai-examplekey1234567890", "xai", "xai-"),
            ("hf_exampletoken123456789", "huggingface", "hf_"),
        ]

        for raw_key, expected_provider, expected_prefix in cases:
            resp = client.post("/api/accounts/validate", json={"api_key": raw_key})
            assert resp.status_code == 200
            data = resp.json()
            assert data["accepted"] is True
            assert data["provider_id"] == expected_provider
            assert data["matched_prefix"] == expected_prefix
            assert data["custom_format"] is False

        # Never reject a non-empty trimmed key with a new/custom prefix
        custom_no_provider = client.post(
            "/api/accounts/validate",
            json={"api_key": "  custom_new_vendor_key_9999  "},
        )
        assert custom_no_provider.status_code == 200
        cdata = custom_no_provider.json()
        assert cdata["accepted"] is True
        assert cdata["custom_format"] is True
        assert cdata["provider_id"] is None
        assert "Custom format" in cdata["message"]

        custom_with_provider = client.post(
            "/api/accounts/validate",
            json={"api_key": "  brandnew-key-123456  ", "provider_id": "google"},
        )
        assert custom_with_provider.status_code == 200
        cpdata = custom_with_provider.json()
        assert cpdata["accepted"] is True
        assert cpdata["custom_format"] is True
        assert cpdata["provider_id"] == "google"
        assert cpdata["provider_name"] == "Google / Gemini"

        # Empty/whitespace-only key still rejected
        empty_resp = client.post("/api/accounts/validate", json={"api_key": "   \t\n  "})
        assert empty_resp.status_code == 400
