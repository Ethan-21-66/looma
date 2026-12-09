from __future__ import annotations

from typing import Any

# Maps model prefixes to canonical provider names.
# Local providers (e.g., ollama/...) intentionally map to None.
MODEL_PREFIX_TO_PROVIDER: tuple[tuple[str, str | None], ...] = (
    ("ollama/", None),
    ("ollama_chat/", None),
    ("gemini/", "gemini"),
    ("google/", "gemini"),
    ("openrouter/", "openrouter"),
    ("anthropic/", "anthropic"),
    ("openai/", "openai"),
    ("groq/", "groq"),
    ("xai/", "xai"),
    ("huggingface/", "huggingface"),
    ("hf/", "huggingface"),
)

# Vault lookup aliases so keys stored under "google" also resolve for "gemini/..." models.
PROVIDER_LOOKUP_ALIASES: dict[str, tuple[str, ...]] = {
    "gemini": ("gemini", "google"),
    "google": ("google", "gemini"),
    "huggingface": ("huggingface", "hf"),
}


def infer_provider_from_model(model: str) -> str | None:
    """Infer the cloud provider identifier from a LiteLLM model string, or None for local models."""
    normalized = (model or "").strip().lower()
    if not normalized:
        return None

    for prefix, provider in MODEL_PREFIX_TO_PROVIDER:
        if normalized.startswith(prefix):
            return provider

    return None


def _lookup_key_in_vault(vault: Any, provider: str) -> str | None:
    """Safely query a key vault instance for a provider or its aliases without mutating env."""
    candidates = PROVIDER_LOOKUP_ALIASES.get(provider, (provider,))
    for candidate in candidates:
        secret: str | None = None
        if hasattr(vault, "get_secret_internal") and callable(vault.get_secret_internal):
            secret = vault.get_secret_internal(candidate)
        elif hasattr(vault, "get_key") and callable(vault.get_key):
            secret = vault.get_key(candidate)
        elif hasattr(vault, "get") and callable(vault.get):
            secret = vault.get(candidate)

        if isinstance(secret, str):
            trimmed = secret.strip()
            if trimmed:
                return trimmed
    return None


def resolve_api_key_for_model(
    model: str,
    vault: Any | None,
    explicit_api_key: str | None = None,
) -> str | None:
    """
    Resolve an API key for `model` without mutating global `os.environ`.
    Returns None for local providers (such as `ollama/...`) or when no key is configured.
    """
    if explicit_api_key is not None:
        trimmed_explicit = explicit_api_key.strip()
        if trimmed_explicit:
            return trimmed_explicit

    provider = infer_provider_from_model(model)
    if provider is None or vault is None:
        return None

    return _lookup_key_in_vault(vault, provider)
