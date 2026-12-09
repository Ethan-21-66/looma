from __future__ import annotations

from dataclasses import dataclass
import json
import logging
import time
from typing import Protocol

logger = logging.getLogger("continuum.key_vault")

SERVICE_NAME_DEFAULT = "continuum-workspace"
PROVIDER_INDEX_KEY = "__connected_providers__"

ORDERED_PROVIDER_PREFIXES: tuple[tuple[str, str, str], ...] = (
    ("sk-or-v1-", "openrouter", "OpenRouter"),
    ("sk-or-", "openrouter", "OpenRouter"),
    ("sk-ant-api03-", "anthropic", "Anthropic"),
    ("sk-ant-sid01-", "anthropic", "Anthropic"),
    ("sk-ant-", "anthropic", "Anthropic"),
    ("AIza", "google", "Google / Gemini"),
    ("AQ.", "google", "Google / Gemini"),
    ("gsk_", "groq", "Groq"),
    ("xai-", "xai", "xAI"),
    ("hf_", "huggingface", "Hugging Face"),
    ("sk-proj-", "openai", "OpenAI"),
    ("sk-svcacct-", "openai", "OpenAI"),
    ("sk-admin-", "openai", "OpenAI"),
    ("sk-", "openai", "OpenAI"),
)

PROVIDER_LABELS: dict[str, str] = {
    "openrouter": "OpenRouter",
    "google": "Google / Gemini",
    "openai": "OpenAI",
    "anthropic": "Anthropic",
    "groq": "Groq",
    "xai": "xAI",
    "huggingface": "Hugging Face",
}

DEFAULT_PROVIDERS: tuple[str, ...] = tuple(PROVIDER_LABELS.keys())


class SecretBackend(Protocol):
    def get_secret(self, service: str, account: str) -> str | None: ...
    def set_secret(self, service: str, account: str, secret: str) -> None: ...
    def delete_secret(self, service: str, account: str) -> bool: ...


class InMemorySecretBackend:
    """In-memory secret store for tests and headless fallback."""

    def __init__(self) -> None:
        self._store: dict[tuple[str, str], str] = {}

    def get_secret(self, service: str, account: str) -> str | None:
        return self._store.get((service, account))

    def set_secret(self, service: str, account: str, secret: str) -> None:
        self._store[(service, account)] = secret

    def delete_secret(self, service: str, account: str) -> bool:
        return self._store.pop((service, account), None) is not None


class KeyringBackend:
    """OS Keychain secret store backed by the `keyring` package (macOS Keychain)."""

    def __init__(self) -> None:
        import keyring
        from keyring.errors import KeyringError, NoKeyringError, PasswordDeleteError

        self._keyring = keyring
        self._KeyringError = KeyringError
        self._NoKeyringError = NoKeyringError
        self._PasswordDeleteError = PasswordDeleteError

    @classmethod
    def is_available(cls) -> bool:
        try:
            import keyring
            from keyring.backends.fail import Keyring as FailKeyring

            backend = keyring.get_keyring()
            if isinstance(backend, FailKeyring):
                return False
            # Probe a harmless read to ensure OS keychain access works in this environment.
            keyring.get_password(SERVICE_NAME_DEFAULT, "__healthcheck_probe__")
            return True
        except Exception:
            return False

    def get_secret(self, service: str, account: str) -> str | None:
        try:
            return self._keyring.get_password(service, account)
        except (self._NoKeyringError, self._KeyringError):
            return None

    def set_secret(self, service: str, account: str, secret: str) -> None:
        self._keyring.set_password(service, account, secret)

    def delete_secret(self, service: str, account: str) -> bool:
        try:
            self._keyring.delete_password(service, account)
            return True
        except self._PasswordDeleteError:
            return False
        except (self._NoKeyringError, self._KeyringError):
            return False


@dataclass(frozen=True)
class KeyDetection:
    provider_id: str | None
    provider_name: str
    matched_prefix: str | None
    custom_format: bool
    masked_key: str


@dataclass(frozen=True)
class AccountStatusRecord:
    provider_id: str
    provider_name: str
    status: str  # "Connected" | "Not Connected"
    masked_key: str | None = None
    matched_prefix: str | None = None
    custom_format: bool = False
    updated_at: float | None = None


def mask_secret_key(raw_key: str) -> str:
    """Return a masked preview of a secret key; never return the full secret."""
    trimmed = raw_key.strip()
    if not trimmed:
        return ""
    if len(trimmed) <= 10:
        return "••••••••"
    return f"{trimmed[:8]}••••••{trimmed[-4:]}"


def create_default_secret_backend() -> tuple[SecretBackend, str]:
    """Use KeyringBackend (macOS Keychain) when available, else fall back cleanly to InMemorySecretBackend."""
    if KeyringBackend.is_available():
        return KeyringBackend(), "keyring"
    logger.info("OS keyring unavailable; falling back to InMemorySecretBackend.")
    return InMemorySecretBackend(), "memory"


class AccountKeyVault:
    """
    Stores provider API keys in a SecretBackend (macOS Keychain via KeyringBackend,
    or InMemorySecretBackend in tests/headless environments).
    Never returns raw keys in status/connect responses or logs.
    """

    def __init__(
        self,
        backend: SecretBackend | None = None,
        *,
        service_name: str = SERVICE_NAME_DEFAULT,
        backend_name: str | None = None,
    ) -> None:
        if backend is None:
            resolved_backend, resolved_name = create_default_secret_backend()
            self._backend = resolved_backend
            self.backend_name = resolved_name
        else:
            self._backend = backend
            self.backend_name = backend_name or type(backend).__name__
        self.service_name = service_name
        self._metadata: dict[str, dict[str, object]] = {}

    def detect_provider(
        self,
        raw_key: str,
        override_provider_id: str | None = None,
    ) -> KeyDetection:
        trimmed = raw_key.strip()
        if not trimmed:
            raise ValueError("API key cannot be empty.")

        masked = mask_secret_key(trimmed)
        for prefix, provider_id, provider_name in ORDERED_PROVIDER_PREFIXES:
            if trimmed.startswith(prefix):
                return KeyDetection(
                    provider_id=provider_id,
                    provider_name=provider_name,
                    matched_prefix=prefix,
                    custom_format=False,
                    masked_key=masked,
                )

        chosen_id = override_provider_id.strip().lower() if override_provider_id else None
        chosen_name = (
            PROVIDER_LABELS.get(chosen_id, chosen_id) if chosen_id else "Custom format"
        )
        return KeyDetection(
            provider_id=chosen_id,
            provider_name=chosen_name,
            matched_prefix=None,
            custom_format=True,
            masked_key=masked,
        )

    def connect(
        self,
        raw_key: str,
        provider_id: str | None = None,
    ) -> AccountStatusRecord:
        trimmed = raw_key.strip()
        if not trimmed:
            raise ValueError("API key cannot be empty.")

        detection = self.detect_provider(trimmed, override_provider_id=provider_id)
        resolved_provider = detection.provider_id
        if not resolved_provider:
            raise ValueError(
                "Custom format key detected — please select a provider_id to connect."
            )

        provider_name = PROVIDER_LABELS.get(resolved_provider, resolved_provider)
        self._backend.set_secret(self.service_name, resolved_provider, trimmed)
        self._record_provider_in_index(resolved_provider)

        now = time.time()
        self._metadata[resolved_provider] = {
            "matched_prefix": detection.matched_prefix,
            "custom_format": detection.custom_format,
            "updated_at": now,
        }
        logger.info("Connected provider=%s masked=%s", resolved_provider, detection.masked_key)

        return AccountStatusRecord(
            provider_id=resolved_provider,
            provider_name=provider_name,
            status="Connected",
            masked_key=detection.masked_key,
            matched_prefix=detection.matched_prefix,
            custom_format=detection.custom_format,
            updated_at=now,
        )

    def list_accounts(self) -> list[AccountStatusRecord]:
        indexed = self._load_provider_index()
        ordered_ids: list[str] = list(DEFAULT_PROVIDERS)
        for pid in indexed:
            if pid not in ordered_ids:
                ordered_ids.append(pid)

        records: list[AccountStatusRecord] = []
        for pid in ordered_ids:
            secret = self._backend.get_secret(self.service_name, pid)
            label = PROVIDER_LABELS.get(pid, pid)
            if secret:
                meta = self._metadata.get(pid, {})
                records.append(
                    AccountStatusRecord(
                        provider_id=pid,
                        provider_name=label,
                        status="Connected",
                        masked_key=mask_secret_key(secret),
                        matched_prefix=meta.get("matched_prefix"),  # type: ignore[arg-type]
                        custom_format=bool(meta.get("custom_format", False)),
                        updated_at=meta.get("updated_at"),  # type: ignore[arg-type]
                    )
                )
            else:
                records.append(
                    AccountStatusRecord(
                        provider_id=pid,
                        provider_name=label,
                        status="Not Connected",
                    )
                )
        return records

    def disconnect(self, provider_id: str) -> AccountStatusRecord:
        pid = provider_id.strip().lower()
        if not pid:
            raise ValueError("provider_id cannot be empty.")
        self._backend.delete_secret(self.service_name, pid)
        self._remove_provider_from_index(pid)
        self._metadata.pop(pid, None)
        logger.info("Disconnected provider=%s", pid)
        return AccountStatusRecord(
            provider_id=pid,
            provider_name=PROVIDER_LABELS.get(pid, pid),
            status="Not Connected",
        )

    def get_secret_internal(self, provider_id: str) -> str | None:
        """Internal-only helper for server-side model calls; never expose via HTTP."""
        pid = provider_id.strip().lower()
        secret = self._backend.get_secret(self.service_name, pid)
        if secret:
            return secret
        if pid == "gemini":
            return self._backend.get_secret(self.service_name, "google")
        if pid == "google":
            return self._backend.get_secret(self.service_name, "gemini")
        return None

    def _load_provider_index(self) -> list[str]:
        raw = self._backend.get_secret(self.service_name, PROVIDER_INDEX_KEY)
        if not raw:
            return []
        try:
            data = json.loads(raw)
            return [str(x) for x in data] if isinstance(data, list) else []
        except Exception:
            return []

    def _record_provider_in_index(self, provider_id: str) -> None:
        items = self._load_provider_index()
        if provider_id not in items:
            items.append(provider_id)
            self._backend.set_secret(self.service_name, PROVIDER_INDEX_KEY, json.dumps(items))

    def _remove_provider_from_index(self, provider_id: str) -> None:
        items = [x for x in self._load_provider_index() if x != provider_id]
        if items:
            self._backend.set_secret(self.service_name, PROVIDER_INDEX_KEY, json.dumps(items))
        else:
            self._backend.delete_secret(self.service_name, PROVIDER_INDEX_KEY)
