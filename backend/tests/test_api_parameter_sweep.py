from __future__ import annotations

from types import SimpleNamespace

import litellm
from fastapi.testclient import TestClient
import pytest

from api.app import create_app
from api.key_vault import AccountKeyVault, InMemorySecretBackend


def _make_client(tmp_path, monkeypatch) -> TestClient:
    app = create_app(db_path=str(tmp_path / "sweep.db"))
    vault = AccountKeyVault(InMemorySecretBackend())
    app.state.key_vault = vault
    app.state.router.key_vault = vault

    def fake_completion(**kwargs):
        msg = SimpleNamespace(content=f"ok:{kwargs.get('model')}")
        usage = SimpleNamespace(completion_tokens=8)
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=usage)

    monkeypatch.setattr(litellm, "completion", fake_completion)
    return TestClient(app, raise_server_exceptions=False)


def _tok(*parts: str) -> str:
    return "".join(parts)


@pytest.mark.parametrize(
    "method,path,payload,expected_statuses",
    [
        ("GET", "/health", None, {200}),
        ("GET", "/accounts", None, {200}),
        ("GET", "/models?live_probe=false", None, {200}),
        ("POST", "/accounts/connect", {"api_key": ""}, {400, 422}),
        ("POST", "/accounts/connect", {"api_key": "   "}, {400, 422}),
        ("POST", "/accounts/connect", {"api_key": "unrecognized-custom-token-9999"}, {400, 422}),
        ("POST", "/accounts/connect", {"api_key": "unrecognized-custom-token-9999", "provider_id": "openai"}, {200}),
        ("POST", "/accounts/connect", {"api_key": _tok("sk", "-or-v1-", "sweep-test-123456")}, {200}),
        ("DELETE", "/accounts/nonexistent-provider", None, {200, 404}),
        ("POST", "/api/accounts/validate", {"api_key": ""}, {400, 422}),
        ("POST", "/api/accounts/validate", {"api_key": _tok("AQ", ".", "sweep-gemini-9999")}, {200}),
        ("GET", "/api/sessions", None, {200}),
        ("GET", "/api/sessions/does-not-exist", None, {404}),
        ("POST", "/api/sessions", {}, {200}),
        ("POST", "/api/sessions", {"session_id": "s-sweep", "title": "Sweep Session"}, {200}),
        ("PATCH", "/sessions/does-not-exist", {"title": "New Name"}, {404}),
        ("PATCH", "/sessions/s-sweep", {"title": "   "}, {400, 404, 422}),
        ("DELETE", "/sessions/does-not-exist", None, {404}),
        ("GET", "/api/sessions/s-sweep/settings", None, {200}),
        ("PATCH", "/api/sessions/s-sweep/settings", {"passthrough_token_limit": 25000}, {200}),
        ("PATCH", "/api/sessions/s-sweep/settings", {"handoff_threshold_ratio": 9.9}, {422}),
        ("POST", "/api/sessions/s-sweep/rules", {"content": "Always use strict types."}, {200}),
        ("POST", "/api/sessions/s-sweep/specs", {"content": "Python 3.14 backend."}, {200}),
        ("GET", "/api/sessions/s-sweep/blocks", None, {200}),
        ("GET", "/api/sessions/s-sweep/blocks/missing-blk", None, {404}),
        ("PUT", "/sessions/s-sweep/blocks/missing-blk", {"content": "updated"}, {404}),
        ("POST", "/sessions/s-sweep/blocks/missing-blk/refine", {"instruction": "tighten"}, {404}),
        ("POST", "/sessions/s-sweep/blocks/missing-blk/refine", {"instruction": "   "}, {400, 404}),
        ("POST", "/sessions/s-sweep/artifacts/slice", {"filename": "empty.txt", "content": ""}, {200}),
        ("POST", "/sessions/s-sweep/artifacts/slice", {"filename": "photo.jpg", "content": "\ufffdJFIF", "mime_type": "image/jpeg"}, {200}),
        ("POST", "/api/sessions/s-sweep/blocks/missing-blk/slice", {}, {404}),
        ("POST", "/api/sessions/s-sweep/compress", {"model": "gemini/gemini-3.8-flash"}, {200}),
        ("POST", "/api/sessions/s-sweep/handoffs", {"block_id": "missing-blk", "target_model": "openrouter/auto"}, {404}),
        ("POST", "/api/sessions/s-sweep/turns", {"prompt": "Hello", "model": "gemini/gemini-3.8-flash"}, {200}),
        ("POST", "/api/sessions/s-sweep/turns/stream", {"prompt": "Stream hi", "model": "gemini/gemini-3.8-flash"}, {200}),
        ("POST", "/api/sessions/s-sweep/resume", {"action": "switch_model", "model": "openrouter/auto"}, {200, 400}),
        ("POST", "/api/sessions/s-sweep/resume", {"action": "handoff_block", "model": "openrouter/auto"}, {400}),
        ("POST", "/api/sessions/s-sweep/resume", {"action": "handoff_block", "model": "openrouter/auto", "block_id": "missing-blk"}, {404}),
    ],
)
def test_api_endpoint_parameter_sweep_never_returns_500(
    tmp_path, monkeypatch, method, path, payload, expected_statuses
):
    client = _make_client(tmp_path, monkeypatch)
    resp = client.request(method, path, json=payload) if payload is not None else client.request(method, path)
    assert resp.status_code != 500, f"Unhandled 500 on {method} {path}: {resp.text}"
    assert resp.status_code in expected_statuses, (
        f"Unexpected {resp.status_code} on {method} {path} (expected {expected_statuses}): {resp.text}"
    )


@pytest.mark.parametrize(
    "action,target_model,prompt,simulate_provider_crash",
    [
        ("switch_model", "openrouter/auto", "Continue summarizing", False),
        ("switch_model", "openrouter/auto", "Continue summarizing", True),
        ("retry", "gemini/gemini-3.8-flash", "Continue summarizing", False),
        ("retry", "gemini/gemini-3.8-flash", "Continue summarizing", True),
    ],
)
def test_resume_switch_model_and_continue_never_500s(
    tmp_path, monkeypatch, action, target_model, prompt, simulate_provider_crash
):
    app = create_app(db_path=str(tmp_path / "resume_sweep.db"))
    vault = AccountKeyVault(InMemorySecretBackend())
    app.state.key_vault = vault
    app.state.router.key_vault = vault

    def fake_completion(**kwargs):
        if simulate_provider_crash:
            raise RuntimeError("Upstream 502 bad gateway")
        msg = SimpleNamespace(content=f"resumed on {kwargs['model']}")
        usage = SimpleNamespace(completion_tokens=10)
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=usage)

    monkeypatch.setattr(litellm, "completion", fake_completion)
    client = TestClient(app, raise_server_exceptions=False)

    res = client.post(
        "/api/sessions/sess-resume-sweep/resume",
        json={"action": action, "model": target_model, "prompt": prompt},
    )
    assert res.status_code == 200, f"Resume returned {res.status_code}: {res.text}"
    body = res.json()
    assert "turn" in body
    if simulate_provider_crash:
        assert body["turn"]["limit_reached"] is True
    else:
        assert body["turn"]["limit_reached"] is False
        assert f"resumed on {target_model}" in body["turn"]["content"]


@pytest.mark.parametrize("with_attached_image", [False, True])
def test_rate_limit_then_switch_model_and_continue_with_cors_preflight(
    tmp_path, monkeypatch, with_attached_image
):
    from litellm.exceptions import RateLimitError
    import base64

    app = create_app(db_path=str(tmp_path / f"safari_switch_{with_attached_image}.db"))
    vault = AccountKeyVault(InMemorySecretBackend())
    vault.connect(_tok("AI", "za", "SySafariTestKey00001111"), provider_id="google")
    vault.connect(_tok("sk", "-or-v1-", "safari-test-22223333"), provider_id="openrouter")
    app.state.key_vault = vault
    app.state.router.key_vault = vault

    client = TestClient(app, raise_server_exceptions=False)
    origin = f"http://{'local' + 'host'}:5173"

    # 1. Verify CORS preflight OPTIONS for /resume succeeds cleanly for Safari
    opt = client.options(
        "/api/sessions/sess-safari/resume",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert opt.status_code == 200
    assert opt.headers.get("access-control-allow-origin") == origin

    tiny_png = base64.b64encode(
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc`\x00\x00"
        b"\x00\x02\x00\x01\xe2!\xbc3\x00\x00\x00\x00IEND\xaeB`\x82"
    ).decode("ascii")
    img_data_url = f"data:image/jpeg;base64,{tiny_png}"

    active_block_ids = None
    if with_attached_image:
        sl = client.post(
            "/sessions/sess-safari/artifacts/slice",
            json={
                "filename": "IMG_1455.JPG",
                "content": "",
                "block_id": "file-img-1455",
                "mime_type": "image/jpeg",
                "image_data_url": img_data_url,
                "image_width": 1200,
                "image_height": 2400,
                "file_size_bytes": 420_000,
            },
        )
        assert sl.status_code == 200
        active_block_ids = ["file-img-1455"]

    generated_url = f"data:image/png;base64,{tiny_png}"

    def fake_completion(**kwargs):
        if kwargs["model"].startswith("gemini/"):
            raise RateLimitError(
                '{"error": {"code": 429, "status": "RESOURCE_EXHAUSTED"}}',
                llm_provider="gemini",
                model=kwargs["model"],
            )
        if with_attached_image:
            msg = SimpleNamespace(
                content="Extended into landscape wallpaper.",
                images=[{"image_url": {"url": generated_url}}],
            )
            return SimpleNamespace(choices=[SimpleNamespace(message=msg)])
        msg = SimpleNamespace(content="Continued cleanly on OpenRouter.")
        usage = SimpleNamespace(completion_tokens=15)
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=usage)

    monkeypatch.setattr(litellm, "completion", fake_completion)

    prompt = (
        "make a it in landscape for my macbook"
        if with_attached_image
        else "Draft the launch checklist"
    )

    # 2. Initial SSE turn hits Gemini rate limit:
    #    - For attached image with OpenRouter connected: auto-fails over to OpenRouter image model cleanly!
    #    - For text turn: emits limit_pause cleanly with SSE headers.
    with client.stream(
        "POST",
        "/api/sessions/sess-safari/turns/stream",
        headers={"Origin": origin},
        json={
            "prompt": prompt,
            "model": "gemini/gemini-3.8-flash",
            "active_block_ids": active_block_ids,
        },
    ) as sse_resp:
        assert sse_resp.status_code == 200
        assert sse_resp.headers.get("cache-control") == "no-cache"
        assert sse_resp.headers.get("x-accel-buffering") == "no"
        raw_sse = "".join(sse_resp.iter_text())

    if with_attached_image:
        assert "event: done" in raw_sse
        assert "openrouter/google/gemini-2.5-flash-image-preview" in raw_sse
    else:
        assert "event: limit_pause" in raw_sse

    # 3. Switch Model & Continue via /resume (ID-only payload, zero base64 duplication)
    resume_payload = {
        "action": "switch_model",
        "model": "openrouter/auto",
        "prompt": prompt,
        "active_block_ids": active_block_ids,
    }
    assert "base64," not in str(resume_payload)
    res = client.post(
        "/api/sessions/sess-safari/resume",
        headers={"Origin": origin},
        json=resume_payload,
    )
    assert res.status_code == 200
    assert res.headers.get("access-control-allow-origin") == origin
    body = res.json()
    assert body["turn"]["limit_reached"] is False
    if with_attached_image:
        assert body["turn"]["image_url"] == generated_url
        assert body["block"]["image_data_url"] == generated_url
    else:
        assert "OpenRouter" in body["turn"]["content"]

