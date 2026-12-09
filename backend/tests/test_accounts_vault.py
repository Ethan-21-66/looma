from __future__ import annotations

import logging

from fastapi.testclient import TestClient

from api.app import create_app
from api.key_vault import AccountKeyVault, InMemorySecretBackend


def test_vault_connect_list_disconnect_never_leaks_raw_key(tmp_path, caplog):
    backend = InMemorySecretBackend()
    vault = AccountKeyVault(backend=backend, backend_name="memory")
    app = create_app(db_path=tmp_path / "vault_test.sqlite3", key_vault=vault)

    raw_openrouter = "sk-or-v1-secret999999999999abcd"
    raw_anthropic = "sk-ant-api03-secret8888888888wxyz"
    raw_google_aq = "AQ.Ab8RN6secret7777777777mnop"
    raw_groq = "gsk_secret6666666666qrst"
    raw_xai = "xai-secret5555555555uvwx"
    raw_hf = "hf_secret4444444444yzab"

    with caplog.at_level(logging.INFO):
        with TestClient(app) as client:
            # Connect with surrounding whitespace — should trim and auto-detect specific prefixes
            r_or = client.post("/accounts/connect", json={"api_key": f"  {raw_openrouter} \n"})
            assert r_or.status_code == 200
            d_or = r_or.json()
            assert d_or["provider_id"] == "openrouter"
            assert d_or["matched_prefix"] == "sk-or-v1-"
            assert d_or["status"] == "Connected"
            assert raw_openrouter not in r_or.text
            assert d_or["masked_key"].endswith("abcd")

            for key_val, expected_provider, expected_prefix in [
                (raw_anthropic, "anthropic", "sk-ant-api03-"),
                (raw_google_aq, "google", "AQ."),
                (raw_groq, "groq", "gsk_"),
                (raw_xai, "xai", "xai-"),
                (raw_hf, "huggingface", "hf_"),
            ]:
                resp = client.post("/accounts/connect", json={"api_key": key_val})
                assert resp.status_code == 200
                body = resp.json()
                assert body["provider_id"] == expected_provider
                assert body["matched_prefix"] == expected_prefix
                assert key_val not in resp.text

            # Custom format key with explicit provider_id succeeds
            r_custom = client.post(
                "/accounts/connect",
                json={"api_key": "  brandnew_vendor_secret_1234  ", "provider_id": "openai"},
            )
            assert r_custom.status_code == 200
            c_body = r_custom.json()
            assert c_body["provider_id"] == "openai"
            assert c_body["custom_format"] is True
            assert "brandnew_vendor_secret_1234" not in r_custom.text

            # GET /accounts returns masked previews only
            listed = client.get("/accounts")
            assert listed.status_code == 200
            l_data = listed.json()
            assert l_data["backend"] == "memory"
            for secret in (raw_openrouter, raw_anthropic, raw_google_aq, raw_groq, raw_xai, raw_hf):
                assert secret not in listed.text

            by_id = {item["provider_id"]: item for item in l_data["accounts"]}
            assert by_id["openrouter"]["status"] == "Connected"
            assert by_id["anthropic"]["status"] == "Connected"
            assert by_id["google"]["status"] == "Connected"
            assert by_id["openai"]["status"] == "Connected"

            # Verify backend actually stores trimmed raw secret internally
            assert vault.get_secret_internal("openrouter") == raw_openrouter

            # DELETE /accounts/{provider} removes key and updates status
            del_resp = client.delete("/accounts/openrouter")
            assert del_resp.status_code == 200
            assert del_resp.json()["status"] == "Not Connected"
            assert vault.get_secret_internal("openrouter") is None

            listed_after = client.get("/accounts").json()
            after_by_id = {item["provider_id"]: item for item in listed_after["accounts"]}
            assert after_by_id["openrouter"]["status"] == "Not Connected"
            assert after_by_id["openrouter"]["masked_key"] is None

    # Ensure raw secrets never appeared in logs
    for secret in (raw_openrouter, raw_anthropic, raw_google_aq, raw_groq, raw_xai, raw_hf):
        assert secret not in caplog.text


def test_vault_rejects_empty_or_unassigned_custom_key(tmp_path):
    vault = AccountKeyVault(backend=InMemorySecretBackend(), backend_name="memory")
    app = create_app(db_path=tmp_path / "vault_err.sqlite3", key_vault=vault)

    with TestClient(app) as client:
        assert client.post("/accounts/connect", json={"api_key": "   "}).status_code == 400
        assert (
            client.post("/accounts/connect", json={"api_key": "unrecognized_prefix_9999"}).status_code
            == 400
        )
