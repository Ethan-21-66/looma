from __future__ import annotations

from api.key_vault import AccountKeyVault, InMemorySecretBackend, KeyringBackend
import desktop


def test_desktop_launcher_url_and_offline_server_check():
    url = desktop.build_workspace_url("127.0.0.1", 8000)
    assert url.endswith(":8000/")
    # Unbound high port should cleanly return False without raising
    assert desktop.is_server_ready("127.0.0.1", 59991, timeout=0.1) is False


def test_key_vault_falls_back_cleanly_when_os_keyring_unavailable(monkeypatch):
    monkeypatch.setattr(KeyringBackend, "is_available", classmethod(lambda cls: False))
    vault = AccountKeyVault()
    assert vault.backend_name == "memory"
    assert isinstance(vault._backend, InMemorySecretBackend)

    rec = vault.connect("AIzaSyCrossPlatformVaultTest1234")
    assert rec.status == "Connected"
    assert rec.provider_id == "google"
    assert "AIzaSyCrossPlatformVaultTest1234" not in (rec.masked_key or "")
