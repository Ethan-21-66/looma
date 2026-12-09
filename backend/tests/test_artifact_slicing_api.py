from __future__ import annotations

from fastapi.testclient import TestClient

from api.app import create_app
from api.key_vault import AccountKeyVault, InMemorySecretBackend


def test_post_artifacts_slice_saves_block_and_generates_indexed_slices(tmp_path):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "slice_api.sqlite3", key_vault=vault)

    # Build a 90-line source file
    content = "\n".join(
        f"def fn_{i}(x: int) -> int: return x + {i}  # implementation detail line {i}"
        for i in range(1, 91)
    )

    with TestClient(app) as client:
        resp = client.post(
            "/sessions/s-files/artifacts/slice",
            json={
                "filename": "pipeline.py",
                "content": content,
                "max_lines_per_slice": 30,
                "max_tokens_per_slice": 500,
                "model": "gpt-4o",
            },
        )
        assert resp.status_code == 200
        data = resp.json()

        assert data["block"]["title"] == "pipeline.py"
        assert data["block"]["status"] == "COMMITTED"
        assert data["estimated_tokens"] > 100
        assert data["slice_count"] >= 3
        assert len(data["slices"]) == data["slice_count"]

        # Verify slices are contiguous from line 1 to line 90
        assert data["slices"][0]["start_line"] == 1
        assert data["slices"][-1]["end_line"] == 90
        for prev, nxt in zip(data["slices"], data["slices"][1:]):
            assert nxt["start_line"] == prev["end_line"] + 1

        # Verify block was persisted to SQLite and is retrievable
        blk_id = data["block"]["block_id"]
        fetched = client.get(f"/api/sessions/s-files/blocks/{blk_id}")
        assert fetched.status_code == 200
        assert fetched.json()["title"] == "pipeline.py"


def test_post_artifacts_slice_handles_empty_file_gracefully(tmp_path):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "slice_empty.sqlite3", key_vault=vault)

    with TestClient(app) as client:
        resp = client.post(
            "/sessions/s-empty/artifacts/slice",
            json={"filename": "empty.txt", "content": ""},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["estimated_tokens"] == 0
        assert data["slice_count"] == 1
        assert data["block"]["title"] == "empty.txt"
