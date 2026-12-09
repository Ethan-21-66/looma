from __future__ import annotations

from fastapi.testclient import TestClient

from api.app import create_app
from api.key_vault import AccountKeyVault, InMemorySecretBackend


class DummyResp:
    def __init__(self, text: str, completion_tokens: int = 20) -> None:
        self.choices = [type("C", (), {"message": type("M", (), {"content": text})()})()]
        self.usage = type("U", (), {"completion_tokens": completion_tokens})()


def test_put_block_update_preserves_tail_anchor_and_other_blocks(tmp_path):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "canvas_update.sqlite3", key_vault=vault)

    with TestClient(app) as client:
        client.post("/api/sessions", json={"session_id": "s-blk"})
        client.post(
            "/api/sessions/s-blk/blocks",
            json={
                "block_id": "blk-1",
                "title": "Spec v1",
                "content": "Initial draft line 1",
                "status": "DRAFT",
            },
        )
        client.post(
            "/api/sessions/s-blk/blocks",
            json={
                "block_id": "blk-2",
                "title": "Sibling Block",
                "content": "Do not modify me",
                "status": "COMMITTED",
            },
        )

        upd = client.put(
            "/sessions/s-blk/blocks/blk-1",
            json={
                "content": "Updated draft line 1\nAdded line 2 tail",
                "title": "Spec v2",
                "status": "COMMITTED",
            },
        )
        assert upd.status_code == 200
        body = upd.json()
        assert body["title"] == "Spec v2"
        assert body["status"] == "COMMITTED"
        assert body["content"] == "Updated draft line 1\nAdded line 2 tail"
        assert body["tail_anchor"].endswith("Added line 2 tail")

        # Sibling block remains untouched
        sib = client.get("/api/sessions/s-blk/blocks/blk-2").json()
        assert sib["content"] == "Do not modify me"


def test_refine_single_block_only_updates_target_and_uses_vault_key(tmp_path, monkeypatch):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    vault.connect("AIzaSyCanvasRefineKey123456")
    app = create_app(db_path=tmp_path / "canvas_refine.sqlite3", key_vault=vault)

    seen_keys: list[str | None] = []

    def fake_completion(model, messages, **kw):
        seen_keys.append(kw.get("api_key"))
        return DummyResp("def add(a: int, b: int) -> int:\n    return a + b\n")

    monkeypatch.setattr("litellm.completion", fake_completion)

    with TestClient(app) as client:
        client.post("/api/sessions", json={"session_id": "s-ref"})
        client.post(
            "/api/sessions/s-ref/blocks",
            json={
                "block_id": "blk-code",
                "title": "math.py",
                "content": "def add(a, b):\n    return a + b",
                "status": "DRAFT",
                "model_used": "gemini/gemini-2.5-flash",
            },
        )
        client.post(
            "/api/sessions/s-ref/blocks",
            json={
                "block_id": "blk-other",
                "title": "notes.md",
                "content": "Unchanged notes",
                "status": "COMMITTED",
            },
        )

        ref = client.post(
            "/sessions/s-ref/blocks/blk-code/refine",
            json={"instruction": "Add strict Python type annotations.", "model": "gemini/gemini-2.5-flash"},
        )
        assert ref.status_code == 200
        data = ref.json()
        assert data["block_id"] == "blk-code"
        assert "def add(a: int, b: int) -> int:" in data["content"]
        assert seen_keys == ["AIzaSyCanvasRefineKey123456"]

        other = client.get("/api/sessions/s-ref/blocks/blk-other").json()
        assert other["content"] == "Unchanged notes"


def test_handoff_records_pre_handoff_length_and_added_text(tmp_path, monkeypatch):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "canvas_handoff_diff.sqlite3", key_vault=vault)

    monkeypatch.setattr(
        "litellm.completion",
        lambda model, messages, **kw: DummyResp("step 2\nstep 3: done"),
    )

    with TestClient(app) as client:
        client.post("/api/sessions", json={"session_id": "s-ho"})
        initial = "step 1\nstep 2"
        client.post(
            "/api/sessions/s-ho/blocks",
            json={
                "block_id": "blk-plan",
                "title": "Plan",
                "content": initial,
                "status": "PARTIAL",
                "model_used": "openai/gpt-4o",
            },
        )

        ho = client.post(
            "/api/sessions/s-ho/handoffs",
            json={"block_id": "blk-plan", "target_model": "gemini/gemini-2.5-pro"},
        )
        assert ho.status_code == 200
        blk = ho.json()["block"]
        assert blk["status"] == "COMMITTED"
        assert blk["pre_handoff_length"] == len(initial)
        assert blk["handoff_added_text"] == "\nstep 3: done"
        assert blk["content"] == "step 1\nstep 2\nstep 3: done"

        # Persists cleanly in SQLite on subsequent GET
        fetched = client.get("/api/sessions/s-ho/blocks/blk-plan").json()
        assert fetched["pre_handoff_length"] == len(initial)
        assert fetched["handoff_added_text"] == "\nstep 3: done"
