from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request
import httpx
from pydantic import BaseModel

from .key_vault import AccountKeyVault

models_router = APIRouter(tags=["models"])

OLLAMA_HOST = "127.0.0.1"
OLLAMA_PORT = 11434
OLLAMA_TAGS_URL = f"http://{OLLAMA_HOST}:{OLLAMA_PORT}/api/tags"


class DiscoveredModel(BaseModel):
    id: str
    label: str
    provider: str
    provider_id: str
    connected: bool = True
    context_window: int = 128_000
    tag: str = "Cloud"
    local: bool = False
    supports_image_generation: bool = False


class ModelsListResponse(BaseModel):
    models: list[DiscoveredModel]
    ollama_available: bool = False


CURATED_PROVIDER_MODELS: dict[str, list[dict[str, Any]]] = {
    "google": [
        {
            "id": "gemini/gemini-3.8-flash",
            "label": "Gemini 3.8 Flash",
            "provider": "Google",
            "context_window": 1_000_000,
            "tag": "Fast • 1M ctx",
        },
        {
            "id": "gemini/gemini-3.1-pro-preview",
            "label": "Gemini 3.1 Pro Preview",
            "provider": "Google",
            "context_window": 1_000_000,
            "tag": "Deep Reasoning",
        },
        {
            "id": "gemini/gemini-2.5-flash-image",
            "label": "Gemini 2.5 Flash Image (Gen & Edit)",
            "provider": "Google",
            "context_window": 1_000_000,
            "tag": "Image Gen & Edit",
            "supports_image_generation": True,
        },
        {
            "id": "gemini/gemini-3.1-flash-image-preview",
            "label": "Gemini 3.1 Flash Image Preview",
            "provider": "Google",
            "context_window": 1_000_000,
            "tag": "Image Gen & Edit",
            "supports_image_generation": True,
        },
    ],
    "openai": [
        {
            "id": "openai/gpt-4o",
            "label": "GPT-4o",
            "provider": "OpenAI",
            "context_window": 128_000,
            "tag": "Balanced",
        },
        {
            "id": "openai/gpt-4o-mini",
            "label": "GPT-4o Mini",
            "provider": "OpenAI",
            "context_window": 128_000,
            "tag": "Fast • Low Cost",
        },
        {
            "id": "openai/o3-mini",
            "label": "o3-mini",
            "provider": "OpenAI",
            "context_window": 200_000,
            "tag": "Reasoning",
        },
        {
            "id": "openai/dall-e-3",
            "label": "DALL·E 3 (Image Gen)",
            "provider": "OpenAI",
            "context_window": 32_768,
            "tag": "Image Gen",
            "supports_image_generation": True,
        },
    ],
    "anthropic": [
        {
            "id": "anthropic/claude-sonnet-4-5",
            "label": "Claude Sonnet 4.5",
            "provider": "Anthropic",
            "context_window": 200_000,
            "tag": "Writing & Code",
        },
        {
            "id": "anthropic/claude-3-5-haiku-latest",
            "label": "Claude 3.5 Haiku",
            "provider": "Anthropic",
            "context_window": 200_000,
            "tag": "Fast",
        },
    ],
    "openrouter": [
        {
            "id": "openrouter/auto",
            "label": "OpenRouter Auto",
            "provider": "OpenRouter",
            "context_window": 200_000,
            "tag": "Auto Router",
        },
        {
            "id": "openrouter/google/gemini-2.5-flash-image-preview",
            "label": "Gemini 2.5 Flash Image (OpenRouter)",
            "provider": "OpenRouter",
            "context_window": 1_000_000,
            "tag": "Image Gen & Edit",
            "supports_image_generation": True,
        },
        {
            "id": "openrouter/black-forest-labs/flux.2-klein-4b",
            "label": "FLUX.2 Klein 4B (OpenRouter)",
            "provider": "OpenRouter",
            "context_window": 32_768,
            "tag": "Image Gen",
            "supports_image_generation": True,
        },
        {
            "id": "openrouter/anthropic/claude-sonnet-4.5",
            "label": "Claude Sonnet 4.5 (OpenRouter)",
            "provider": "OpenRouter",
            "context_window": 200_000,
            "tag": "Writing & Code",
        },
        {
            "id": "openrouter/google/gemini-3.1-pro-preview",
            "label": "Gemini 3.1 Pro (OpenRouter)",
            "provider": "OpenRouter",
            "context_window": 1_000_000,
            "tag": "Deep Reasoning",
        },
    ],
    "groq": [
        {
            "id": "groq/llama-3.3-70b-versatile",
            "label": "Llama 3.3 70B (Groq)",
            "provider": "Groq",
            "context_window": 128_000,
            "tag": "Ultra-Fast",
        },
    ],
    "xai": [
        {
            "id": "xai/grok-3-mini",
            "label": "Grok 3 Mini",
            "provider": "xAI",
            "context_window": 131_072,
            "tag": "Reasoning",
        },
    ],
    "huggingface": [
        {
            "id": "huggingface/meta-llama/Llama-3.3-70B-Instruct",
            "label": "Llama 3.3 70B (HF)",
            "provider": "Hugging Face",
            "context_window": 128_000,
            "tag": "Open Weights",
        },
    ],
}


def _get_vault(request: Request) -> AccountKeyVault:
    vault = getattr(request.app.state, "key_vault", None)
    if vault is None:
        vault = AccountKeyVault()
        request.app.state.key_vault = vault
    return vault


def _probe_ollama_models(timeout: float = 0.8) -> tuple[bool, list[DiscoveredModel]]:
    """Query local Ollama /api/tags with a short timeout; fail gracefully if not running."""
    try:
        resp = httpx.get(OLLAMA_TAGS_URL, timeout=timeout)
        if resp.status_code != 200:
            return False, []
        payload = resp.json()
        raw_models = payload.get("models", []) if isinstance(payload, dict) else []
        discovered: list[DiscoveredModel] = []
        for entry in raw_models:
            name = entry.get("name") if isinstance(entry, dict) else None
            if not name:
                continue
            discovered.append(
                DiscoveredModel(
                    id=f"ollama/{name}",
                    label=f"{name} (Local)",
                    provider="Ollama",
                    provider_id="ollama",
                    connected=True,
                    context_window=32_768,
                    tag="Local • Free",
                    local=True,
                )
            )
        return True, discovered
    except Exception:
        return False, []


def _probe_live_cloud_models(
    provider_id: str,
    api_key: str,
    *,
    timeout: float = 1.2,
) -> list[DiscoveredModel] | None:
    """
    Attempt a fast live model-list call for supported providers.
    Returns None on any network/auth/timeout error so callers fall back to curated models.
    Never logs or includes api_key in returned objects.
    """
    try:
        if provider_id in ("google", "gemini"):
            resp = httpx.get(
                "https://generativelanguage.googleapis.com/v1beta/models",
                params={"key": api_key},
                timeout=timeout,
            )
            if resp.status_code != 200:
                return None
            items = resp.json().get("models", [])
            models: list[DiscoveredModel] = []
            for m in items:
                name = str(m.get("name", ""))
                methods = m.get("supportedGenerationMethods") or []
                if "generateContent" not in methods or not name.startswith("models/gemini"):
                    continue
                short = name.removeprefix("models/")
                is_img_cap = "-image" in short.lower() or "imagen" in short.lower()
                models.append(
                    DiscoveredModel(
                        id=f"gemini/{short}",
                        label=str(m.get("displayName") or short),
                        provider="Google",
                        provider_id="google",
                        connected=True,
                        context_window=int(m.get("inputTokenLimit") or 1_000_000),
                        tag="Image Gen & Edit" if is_img_cap else "Live • Gemini",
                        supports_image_generation=is_img_cap,
                    )
                )
            return models[:12] if models else None

        if provider_id == "openai":
            resp = httpx.get(
                "https://api.openai.com/v1/models",
                headers={"Authorization": f"Bearer {api_key}"},
                timeout=timeout,
            )
            if resp.status_code != 200:
                return None
            items = resp.json().get("data", [])
            preferred = [
                str(m.get("id", ""))
                for m in items
                if str(m.get("id", "")).startswith(("gpt-4o", "o3", "o4", "gpt-4.1"))
            ]
            if not preferred:
                return None
            return [
                DiscoveredModel(
                    id=f"openai/{mid}",
                    label=mid,
                    provider="OpenAI",
                    provider_id="openai",
                    connected=True,
                    context_window=128_000,
                    tag="Live • OpenAI",
                )
                for mid in sorted(set(preferred))[:12]
            ]

        if provider_id == "groq":
            resp = httpx.get(
                "https://api.groq.com/openai/v1/models",
                headers={"Authorization": f"Bearer {api_key}"},
                timeout=timeout,
            )
            if resp.status_code != 200:
                return None
            items = resp.json().get("data", [])
            models = [
                DiscoveredModel(
                    id=f"groq/{m['id']}",
                    label=f"{m['id']} (Groq)",
                    provider="Groq",
                    provider_id="groq",
                    connected=True,
                    context_window=int(m.get("context_window") or 128_000),
                    tag="Live • Ultra-Fast",
                )
                for m in items
                if isinstance(m, dict) and m.get("id")
            ]
            return models[:10] if models else None

        if provider_id == "xai":
            resp = httpx.get(
                "https://api.x.ai/v1/models",
                headers={"Authorization": f"Bearer {api_key}"},
                timeout=timeout,
            )
            if resp.status_code != 200:
                return None
            items = resp.json().get("data", [])
            models = [
                DiscoveredModel(
                    id=f"xai/{m['id']}",
                    label=str(m["id"]),
                    provider="xAI",
                    provider_id="xai",
                    connected=True,
                    context_window=131_072,
                    tag="Live • xAI",
                )
                for m in items
                if isinstance(m, dict) and m.get("id")
            ]
            return models[:10] if models else None
    except Exception:
        return None
    return None


def _curated_models_for_provider(provider_id: str) -> list[DiscoveredModel]:
    canonical = "google" if provider_id == "gemini" else provider_id
    entries = CURATED_PROVIDER_MODELS.get(canonical, [])
    return [
        DiscoveredModel(
            id=entry["id"],
            label=entry["label"],
            provider=entry["provider"],
            provider_id=canonical,
            connected=True,
            context_window=entry["context_window"],
            tag=entry["tag"],
            local=False,
            supports_image_generation=bool(entry.get("supports_image_generation", False)),
        )
        for entry in entries
    ]


@models_router.get("/models", response_model=ModelsListResponse)
def list_available_models(
    request: Request,
    live_probe: bool = Query(default=True, description="Attempt live provider model listing with short timeout."),
) -> ModelsListResponse:
    vault = _get_vault(request)
    discovered: list[DiscoveredModel] = []
    seen_ids: set[str] = set()

    for acc in vault.list_accounts():
        if acc.status != "Connected":
            continue
        provider_id = acc.provider_id
        provider_models: list[DiscoveredModel] | None = None

        if live_probe:
            secret = vault.get_secret_internal(provider_id)
            if secret:
                provider_models = _probe_live_cloud_models(provider_id, secret)

        if not provider_models:
            provider_models = _curated_models_for_provider(provider_id)

        for model in provider_models:
            if model.id not in seen_ids:
                seen_ids.add(model.id)
                discovered.append(model)

    ollama_ok, ollama_models = _probe_ollama_models()
    for om in ollama_models:
        if om.id not in seen_ids:
            seen_ids.add(om.id)
            discovered.append(om)

    return ModelsListResponse(models=discovered, ollama_available=ollama_ok)
