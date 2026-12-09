from __future__ import annotations

import base64
import json
from types import SimpleNamespace

import litellm
from fastapi.testclient import TestClient

from api.app import create_app
from api.key_vault import AccountKeyVault, InMemorySecretBackend
from orchestrator.ledger import LedgerStore
from orchestrator.router import (
    WorkspaceRouter,
    is_image_generation_prompt,
    is_image_model,
    select_image_model_for,
)


TINY_PNG_B64 = base64.b64encode(
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc`\x00\x00"
    b"\x00\x02\x00\x01\xe2!\xbc3\x00\x00\x00\x00IEND\xaeB`\x82"
).decode("ascii")


def test_image_prompt_and_model_detection():
    assert is_image_generation_prompt("Generate an image of a cyberpunk mountain wallpaper")
    assert is_image_generation_prompt("Draw a minimalist illustration of a lighthouse")
    assert not is_image_generation_prompt("Explain how SQLite WAL mode works")

    # Attached image editing intent
    assert not is_image_generation_prompt("make a it in landscape for my macbook")
    assert is_image_generation_prompt(
        "make a it in landscape for my macbook", has_attached_images=True
    )

    assert is_image_model("gemini/gemini-2.5-flash-image")
    assert is_image_model("gemini/gemini-3.1-flash-image-preview")
    assert is_image_model("openai/dall-e-3")
    assert not is_image_model("gemini/gemini-3.8-flash")

    assert select_image_model_for("gemini/gemini-3.8-flash") == "gemini/gemini-2.5-flash-image"
    assert select_image_model_for("openai/gpt-4o") == "openai/dall-e-3"


def test_router_image_generation_and_attached_image_editing_uses_vault_key(tmp_path, monkeypatch):
    db_path = tmp_path / "img_gen.db"
    ledger = LedgerStore(str(db_path))
    vault = AccountKeyVault(InMemorySecretBackend())
    vault.connect("AIzaSyImageTestKey1234567890", provider_id="google")
    router = WorkspaceRouter(ledger=ledger, key_vault=vault)

    # Save an attached portrait photo block
    ledger.ensure_session("sess-img")
    attached_data_url = f"data:image/jpeg;base64,{TINY_PNG_B64}"
    router.artifacts.ingest_and_slice_artifact(
        "sess-img",
        "IMG_1455.JPG",
        "",
        block_id="file-img-1455",
        mime_type="image/jpeg",
        image_data_url=attached_data_url,
        image_width=1200,
        image_height=2400,
        file_size_bytes=512_000,
    )

    seen_calls: list[dict] = []
    generated_data_url = f"data:image/png;base64,{TINY_PNG_B64}"

    def fake_completion(**kwargs):
        seen_calls.append(kwargs)
        msg = SimpleNamespace(
            content="Extended into a 16:10 landscape MacBook wallpaper.",
            images=[{"image_url": {"url": generated_data_url}}],
        )
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)])

    monkeypatch.setattr(litellm, "completion", fake_completion)

    res = router.send_turn(
        "sess-img",
        "make a it in landscape for my macbook",
        "gemini/gemini-3.8-flash",
        active_block_ids=["file-img-1455"],
    )

    assert len(seen_calls) == 1
    assert seen_calls[0]["model"] == "gemini/gemini-2.5-flash-image"
    assert seen_calls[0]["api_key"] == "AIzaSyImageTestKey1234567890"
    assert seen_calls[0]["modalities"] == ["image", "text"]
    user_parts = seen_calls[0]["messages"][0]["content"]
    assert any(
        p.get("type") == "image_url" and p["image_url"]["url"] == attached_data_url
        for p in user_parts
    )
    assert res.reason == "image_generation"
    assert res.image_url == generated_data_url
    assert res.artifact_block_id is not None

    block = ledger.get_block("sess-img", res.artifact_block_id)
    assert block is not None
    assert block.status == "COMMITTED"
    assert block.mime_type == "image/png"
    assert block.image_data_url == generated_data_url
    assert "\ufffd" not in block.content


def test_api_slice_image_artifact_never_dumps_binary_or_exif(tmp_path):
    app = create_app(db_path=str(tmp_path / "slice_img.db"))
    app.state.key_vault = AccountKeyVault(InMemorySecretBackend())
    client = TestClient(app)

    fake_jpeg_data_url = f"data:image/jpeg;base64,{TINY_PNG_B64}"
    resp = client.post(
        "/sessions/sess-photo/artifacts/slice",
        json={
            "filename": "IMG_1455.JPG",
            "content": "\ufffd\ufffd\x00\x10JFIF\x00\x01\x01Exif\ufffd",
            "mime_type": "image/jpeg",
            "image_data_url": fake_jpeg_data_url,
            "image_width": 4032,
            "image_height": 3024,
            "file_size_bytes": 2_450_000,
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    block = body["block"]

    assert block["title"] == "IMG_1455.JPG"
    assert block["mime_type"] == "image/jpeg"
    assert block["image_data_url"] == fake_jpeg_data_url
    assert block["image_width"] == 4032
    assert block["image_height"] == 3024
    assert block["file_size_bytes"] == 2_450_000
    assert "\ufffd" not in block["content"]
    assert "JFIF" not in block["content"]
    assert "Exif" not in block["content"]
    assert "4032x3024" in block["content"]
    assert "\ufffd" not in block["tail_anchor"]


def test_sse_stream_image_generation_emits_image_url_and_block(tmp_path, monkeypatch):
    app = create_app(db_path=str(tmp_path / "stream_img.db"))
    vault = AccountKeyVault(InMemorySecretBackend())
    vault.connect("AIzaSyStreamImageKey99999999", provider_id="google")
    app.state.key_vault = vault
    app.state.router.key_vault = vault

    generated_data_url = f"data:image/png;base64,{TINY_PNG_B64}"

    def fake_completion(**kwargs):
        msg = SimpleNamespace(
            content="Here is your futuristic neon train station.",
            images=[{"image_url": {"url": generated_data_url}}],
        )
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)])

    monkeypatch.setattr(litellm, "completion", fake_completion)

    client = TestClient(app)
    with client.stream(
        "POST",
        "/api/sessions/sess-sse-img/turns/stream",
        json={
            "prompt": "Create an illustration of a futuristic neon train station",
            "model": "gemini/gemini-3.8-flash",
        },
    ) as resp:
        assert resp.status_code == 200
        raw_text = "".join(resp.iter_text())

    assert "event: done" in raw_text
    done_payload = None
    for frame in raw_text.strip().split("\n\n"):
        if "event: done" in frame:
            for line in frame.splitlines():
                if line.startswith("data: "):
                    done_payload = json.loads(line[6:])
    assert done_payload is not None
    assert done_payload["reason"] == "image_generation"
    assert done_payload["image_url"] == generated_data_url
    assert done_payload["block"] is not None
    assert done_payload["block"]["image_data_url"] == generated_data_url


def test_resume_switch_to_openrouter_preserves_attached_image_and_never_500s(tmp_path, monkeypatch):
    app = create_app(db_path=str(tmp_path / "resume_img.db"))
    vault = AccountKeyVault(InMemorySecretBackend())
    vault.connect("AIzaSyRateLimitedKey11111111", provider_id="google")
    vault.connect("sk-or-v1-resume-test-key-2222", provider_id="openrouter")
    app.state.key_vault = vault
    app.state.router.key_vault = vault

    client = TestClient(app)
    attached_url = f"data:image/jpeg;base64,{TINY_PNG_B64}"
    slice_resp = client.post(
        "/sessions/sess-resume/artifacts/slice",
        json={
            "filename": "IMG_1455.JPG",
            "content": "",
            "block_id": "file-img-1455",
            "mime_type": "image/jpeg",
            "image_data_url": attached_url,
            "image_width": 1200,
            "image_height": 2400,
            "file_size_bytes": 512_000,
        },
    )
    assert slice_resp.status_code == 200

    seen_models: list[str] = []
    generated_url = f"data:image/png;base64,{TINY_PNG_B64}"

    def fake_completion(**kwargs):
        seen_models.append(kwargs["model"])
        if kwargs["model"].startswith("openrouter/"):
            msg = SimpleNamespace(
                content="Switched to OpenRouter and generated landscape wallpaper.",
                images=[{"image_url": {"url": generated_url}}],
            )
            return SimpleNamespace(choices=[SimpleNamespace(message=msg)])
        raise RuntimeError("Upstream 503 overloaded")

    monkeypatch.setattr(litellm, "completion", fake_completion)

    # Switch to OpenRouter via /resume while preserving attached image block
    res = client.post(
        "/api/sessions/sess-resume/resume",
        json={
            "action": "switch_model",
            "model": "openrouter/auto",
            "prompt": "make a it in landscape for my macbook",
            "active_block_ids": ["file-img-1455"],
        },
    )
    assert res.status_code == 200
    payload = res.json()
    assert seen_models[-1] == "openrouter/google/gemini-2.5-flash-image-preview"
    assert payload["turn"]["image_url"] == generated_url
    assert payload["block"] is not None
    assert payload["block"]["image_data_url"] == generated_url

    # Provider error on a normal text resume returns clean limit_reached JSON (HTTP 200, not 500)
    err_res = client.post(
        "/api/sessions/sess-resume/resume",
        json={
            "action": "switch_model",
            "model": "gemini/gemini-3.8-flash",
            "prompt": "Summarize our architecture",
        },
    )
    assert err_res.status_code == 200
    assert err_res.json()["turn"]["limit_reached"] is True
