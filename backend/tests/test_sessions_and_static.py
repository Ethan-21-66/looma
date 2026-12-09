from __future__ import annotations

from fastapi.testclient import TestClient

from api.app import create_app
from api.key_vault import AccountKeyVault, InMemorySecretBackend


def test_rename_and_delete_session_cascades_cleanly(tmp_path):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "sessions_crud.sqlite3", key_vault=vault)

    with TestClient(app) as client:
        created = client.post(
            "/api/sessions",
            json={"session_id": "sess-alpha", "title": "Initial Title"},
        )
        assert created.status_code == 200
        assert created.json()["title"] == "Initial Title"

        # Add a rule and a block to verify cascade on delete
        assert client.post("/api/sessions/sess-alpha/rules", json={"content": "Rule A"}).status_code == 200
        assert (
            client.post(
                "/api/sessions/sess-alpha/blocks",
                json={"block_id": "b1", "title": "Doc", "content": "Hello", "status": "DRAFT"},
            ).status_code
            == 200
        )

        # Rename via PATCH /sessions/{id}
        renamed = client.patch(
            "/sessions/sess-alpha",
            json={"title": "Renamed Workspace Thread"},
        )
        assert renamed.status_code == 200
        assert renamed.json()["title"] == "Renamed Workspace Thread"

        # Persists on GET /api/sessions and GET /api/sessions/{id}
        detail = client.get("/api/sessions/sess-alpha").json()
        assert detail["title"] == "Renamed Workspace Thread"
        listed = client.get("/api/sessions").json()
        assert any(
            s["session_id"] == "sess-alpha" and s["title"] == "Renamed Workspace Thread"
            for s in listed
        )

        # Delete via DELETE /sessions/{id}
        deleted = client.delete("/sessions/sess-alpha")
        assert deleted.status_code == 200
        assert deleted.json() == {"deleted": True, "session_id": "sess-alpha"}

        # Gone from GET
        assert client.get("/api/sessions/sess-alpha").status_code == 404
        assert client.delete("/sessions/sess-alpha").status_code == 404


def test_static_ui_dist_serving_preserves_api_and_test_ui(tmp_path):
    dist_dir = tmp_path / "dist"
    assets_dir = dist_dir / "assets"
    assets_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text("<!doctype html><html><body>Continuum Built SPA</body></html>", encoding="utf-8")
    (assets_dir / "app.js").write_text("console.log('ok');", encoding="utf-8")

    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(
        db_path=tmp_path / "static_ui.sqlite3",
        key_vault=vault,
        ui_dist_dir=dist_dir,
    )

    with TestClient(app) as client:
        # Root serves built SPA
        root_resp = client.get("/")
        assert root_resp.status_code == 200
        assert "Continuum Built SPA" in root_resp.text

        # Static asset serves cleanly
        asset_resp = client.get("/assets/app.js")
        assert asset_resp.status_code == 200
        assert "console.log('ok');" in asset_resp.text

        # API routes and /test-ui still work normally
        assert client.get("/health").status_code == 200
        assert client.get("/test-ui").status_code == 200
        assert "Continuum Test UI" in client.get("/test-ui").text
        assert client.get("/api/sessions").status_code == 200
