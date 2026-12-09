from __future__ import annotations

import re
from typing import Any, Iterator
import uuid

import litellm
from litellm.exceptions import AuthenticationError, RateLimitError

_IMAGE_PROMPT_RE = re.compile(
    r"\b(generate|create|draw|paint|sketch|render|make|design)\s+(me\s+)?(an?\s+|the\s+)?"
    r"([\w-]+\s+){0,4}(image|pic|picture|photo|photograph|wallpaper|illustration|artwork|poster|logo|icon|portrait|drawing)\b",
    re.IGNORECASE,
)

_IMAGE_EDIT_WITH_ATTACHMENT_RE = re.compile(
    r"\b(landscape|portrait|widescreen|16:10|16:9|4:3|macbook|wallpaper|extend|outpaint|expand|"
    r"resize|crop|edit|restyle|transform|upscale|enhance|colorize|remove\s+background|"
    r"make\s+(a\s+)?it|turn\s+(this|it)|convert\s+(this|it))\b",
    re.IGNORECASE,
)

_DATA_IMAGE_URL_RE = re.compile(r"(data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)")


def is_image_model(model: str) -> bool:
    low = (model or "").lower()
    return any(
        tok in low
        for tok in (
            "imagen",
            "dall-e",
            "gpt-image",
            "flux",
            "stable-diffusion",
            "sdxl",
            "-image",
            "image-generation",
        )
    )


OPENROUTER_IMAGE_MODELS: tuple[str, ...] = (
    "openrouter/google/gemini-2.5-flash-image-preview",
    "openrouter/black-forest-labs/flux.2-klein-4b",
)


def is_multimodal_chat_image_model(model: str) -> bool:
    low = (model or "").lower()
    return (
        "-image" in low
        or "image-generation" in low
        or (low.startswith("openrouter/") and is_image_model(model))
    )


def is_image_generation_prompt(prompt: str, *, has_attached_images: bool = False) -> bool:
    text = (prompt or "").strip()
    if not text:
        return False
    if re.search(r"\b(write\s+code|explain|how\s+does|what\s+is|describe)\b", text, re.IGNORECASE):
        return False
    if _IMAGE_PROMPT_RE.search(text):
        return True
    if has_attached_images and _IMAGE_EDIT_WITH_ATTACHMENT_RE.search(text):
        return True
    return False


def select_image_model_for(
    model: str,
    *,
    key_vault: Any | None = None,
    has_attached_images: bool = False,
) -> str:
    """Always resolve to a real image-capable model — never a text-only model."""
    if is_image_model(model):
        return model
    low = (model or "").lower()
    if low.startswith("openrouter/"):
        return OPENROUTER_IMAGE_MODELS[0]
    if low.startswith(("gemini/", "google/")):
        return "gemini/gemini-2.5-flash-image"
    if low.startswith("openai/") and not has_attached_images:
        return "openai/dall-e-3"
    if key_vault is not None and resolve_api_key_for_model(OPENROUTER_IMAGE_MODELS[0], key_vault):
        return OPENROUTER_IMAGE_MODELS[0]
    if key_vault is not None and resolve_api_key_for_model("gemini/gemini-2.5-flash-image", key_vault):
        return "gemini/gemini-2.5-flash-image"
    if not has_attached_images and key_vault is not None and resolve_api_key_for_model("openai/dall-e-3", key_vault):
        return "openai/dall-e-3"
    return "gemini/gemini-2.5-flash-image"


def humanize_provider_error(
    model: str,
    raw_error: str,
    *,
    limit_reason: Any | None = None,
) -> str:
    """
    Convert raw provider/LiteLLM exceptions (JSON dumps, RESOURCE_EXHAUSTED,
    quotaId/quotaMetric walls, RateLimitError) into a brief, plain-English message.
    """
    low_model = (model or "").lower()
    low_err = (raw_error or "").lower()

    if low_model.startswith(("gemini/", "google/")):
        provider = "Gemini"
    elif low_model.startswith("openrouter/"):
        provider = "OpenRouter"
    elif low_model.startswith("openai/"):
        provider = "OpenAI"
    elif low_model.startswith("anthropic/"):
        provider = "Anthropic"
    elif low_model.startswith("groq/"):
        provider = "Groq"
    elif low_model.startswith("xai/"):
        provider = "xAI"
    else:
        provider = "This provider"

    is_image = is_image_model(model)
    reason_val = getattr(limit_reason, "value", str(limit_reason or "")).upper()

    if reason_val == "CONTEXT_THRESHOLD":
        return "Context limit reached for this thread. Your work is saved — switch to a model with a larger context window to keep going."

    is_quota = reason_val == "RATE_OR_QUOTA_LIMIT" or any(
        tok in low_err
        for tok in (
            "resource_exhausted",
            "ratelimiterror",
            "quotaid",
            "quotametric",
            "quota exceeded",
            "rate limit",
            "429",
        )
    )
    if is_quota:
        if is_image:
            return f"{provider} image limit reached. Your work is saved. Switch to another model to keep going right now, or check your provider quota."
        return f"Daily/minute limit reached for {provider}. Your work is saved. Switch to another model to keep going right now, or check your provider quota."

    is_auth = any(
        tok in low_err
        for tok in ("authentication", "api key", "unauthorized", "invalid_api_key", "401", "403")
    )
    if is_auth:
        return f"Authentication needed for {provider}. Connect your key in Accounts or switch to another model."

    is_not_found = any(
        tok in low_err for tok in ("notfounderror", "not found", "404", "does not exist")
    )
    if is_not_found:
        return f"The selected model ({model or 'unknown'}) is currently unavailable. Switch to another model to keep going."

    return f"{provider} couldn't finish this request. Your work is saved — switch to another model to keep going or try again in a moment."

from .artifacts import ArtifactManager
from .compressor import SpanCompressor, SummarizerFn
from .credentials import infer_provider_from_model, resolve_api_key_for_model
from .handoff import BlockHandoffManager
from .ledger import LedgerStore
from .models import (
    BlockStatus,
    EventKind,
    HandoffResult,
    LedgerEvent,
    LimitReason,
    Message,
    SessionConfig,
    StreamChunk,
    TurnResult,
)
from .tokens import count_message_tokens, evaluate_budget


class WorkspaceRouter:
    """
    Phase 1 + Phase 2 + Phase 3 + Vault-aware router supporting:
      1. Zero-overhead single-model passthrough when multi-model mode is off,
         the model hasn't changed, and context/quota limits aren't triggered.
      2. Orchestrated persistence in SQLite when multi-model mode is enabled,
         the active model switches mid-session, or a limit occurs.
      3. Automatic span compression, token-bounded artifact slice injection,
         and cross-model block handoffs.
      4. Automatic fallback model failover on context/rate limits, streaming turns
         with partial artifact block recovery, and dynamic per-call API key resolution.
    """

    def __init__(
        self,
        ledger: LedgerStore,
        default_config: SessionConfig | None = None,
        *,
        key_vault: Any | None = None,
    ) -> None:
        self.ledger = ledger
        self.default_config = default_config or SessionConfig()
        self.key_vault = key_vault
        self.compressor = SpanCompressor(ledger)
        self.artifacts = ArtifactManager(ledger)
        self.handoffs = BlockHandoffManager(ledger, self.artifacts)

    def _build_completion_kwargs(
        self,
        model: str,
        completion_kwargs: dict[str, Any] | None = None,
        *,
        key_vault: Any | None = None,
    ) -> dict[str, Any]:
        """Resolve per-model api_key dynamically without mutating os.environ."""
        kwargs = dict(completion_kwargs or {})
        explicit_key = kwargs.pop("api_key", None)
        explicit_str = explicit_key if isinstance(explicit_key, str) else None
        resolved_key = resolve_api_key_for_model(
            model,
            key_vault if key_vault is not None else self.key_vault,
            explicit_api_key=explicit_str,
        )
        if resolved_key:
            kwargs["api_key"] = resolved_key
        return kwargs

    def send_turn(
        self,
        session_id: str,
        user_prompt: str,
        model: str,
        *,
        history: list[Message] | None = None,
        multi_model_enabled: bool = False,
        config: SessionConfig | None = None,
        completion_kwargs: dict[str, Any] | None = None,
        active_block_ids: list[str] | None = None,
        summarizer: SummarizerFn | None = None,
        key_vault: Any | None = None,
    ) -> TurnResult:
        cfg = self.ledger.ensure_session(session_id, config or self.default_config, model=None)
        attached_images = self._collect_attached_image_urls(session_id, active_block_ids)
        if is_image_model(model) or is_image_generation_prompt(
            user_prompt, has_attached_images=bool(attached_images)
        ):
            return self.generate_image(
                session_id,
                user_prompt,
                model,
                active_block_ids=active_block_ids,
                key_vault=key_vault,
                completion_kwargs=completion_kwargs,
            )

        prev_model = self.ledger.get_last_active_model(session_id)
        model_switched = prev_model is not None and prev_model != model
        use_layer = bool(multi_model_enabled or model_switched or active_block_ids)

        if not use_layer:
            messages = [m.to_litellm() for m in (history or [])]
            messages.append({"role": "user", "content": user_prompt})

            budget = evaluate_budget(
                messages,
                model,
                passthrough_limit=cfg.passthrough_token_limit,
                handoff_threshold_ratio=cfg.handoff_threshold_ratio,
                reserved_output_tokens=cfg.reserved_output_tokens,
                default_context_window=cfg.default_context_window,
            )
            if budget.exceeds_handoff_threshold:
                if cfg.auto_switch_on_limit and cfg.fallback_models:
                    return self._failover_from_passthrough(
                        session_id=session_id,
                        user_prompt=user_prompt,
                        failed_model=model,
                        history=history or [],
                        cfg=cfg,
                        limit_reason=LimitReason.CONTEXT_THRESHOLD,
                        completion_kwargs=completion_kwargs,
                        active_block_ids=active_block_ids,
                        summarizer=summarizer,
                        key_vault=key_vault,
                    )
                return self._handle_limit_pause(
                    session_id=session_id,
                    model=model,
                    cfg=cfg,
                    prompt_tokens=budget.prompt_tokens,
                    limit_reason=LimitReason.CONTEXT_THRESHOLD,
                    reason_text=(
                        f"Context reached {budget.prompt_tokens} tokens "
                        f"(threshold {budget.handoff_ceiling_tokens})."
                    ),
                )

            call_kwargs = self._build_completion_kwargs(
                model, completion_kwargs, key_vault=key_vault
            )
            try:
                response = litellm.completion(
                    model=model,
                    messages=messages,
                    **call_kwargs,
                )
            except RateLimitError as exc:
                if cfg.auto_switch_on_limit and cfg.fallback_models:
                    return self._failover_from_passthrough(
                        session_id=session_id,
                        user_prompt=user_prompt,
                        failed_model=model,
                        history=history or [],
                        cfg=cfg,
                        limit_reason=LimitReason.RATE_OR_QUOTA_LIMIT,
                        completion_kwargs=completion_kwargs,
                        active_block_ids=active_block_ids,
                        summarizer=summarizer,
                        key_vault=key_vault,
                    )
                return self._handle_limit_pause(
                    session_id=session_id,
                    model=model,
                    cfg=cfg,
                    prompt_tokens=budget.prompt_tokens,
                    limit_reason=LimitReason.RATE_OR_QUOTA_LIMIT,
                    reason_text=f"Rate/quota limit reached on {model}: {exc}",
                )
            except AuthenticationError:
                return self._handle_auth_pause(
                    model=model,
                    prompt_tokens=budget.prompt_tokens,
                )
            except Exception as exc:
                return self._handle_limit_pause(
                    session_id=session_id,
                    model=model,
                    cfg=cfg,
                    prompt_tokens=budget.prompt_tokens,
                    limit_reason=LimitReason.PROVIDER_ERROR,
                    reason_text=f"Provider error on {model}: {exc}",
                )

            self.ledger.set_last_active_model(session_id, model)
            reply_text = response.choices[0].message.content or ""
            usage = getattr(response, "usage", None)
            completion_tokens = int(getattr(usage, "completion_tokens", 0) or 0)

            return TurnResult(
                content=reply_text,
                model_used=model,
                used_layer=False,
                reason="single_model_passthrough",
                prompt_tokens=budget.prompt_tokens,
                completion_tokens=completion_tokens,
            )

        prompt_tokens_est = evaluate_budget(
            [{"role": "user", "content": user_prompt}],
            model,
            passthrough_limit=cfg.passthrough_token_limit,
            handoff_threshold_ratio=cfg.handoff_threshold_ratio,
            reserved_output_tokens=cfg.reserved_output_tokens,
            default_context_window=cfg.default_context_window,
        ).prompt_tokens

        self.ledger.append_event(
            session_id,
            EventKind.CHAT_TURN,
            role="user",
            content=user_prompt,
            token_count=prompt_tokens_est,
            metadata={"model": model, "switched_from": prev_model if model_switched else None},
        )

        return self._execute_orchestrated_with_failover(
            session_id=session_id,
            primary_model=model,
            prev_model=prev_model,
            model_switched=model_switched,
            cfg=cfg,
            active_block_ids=active_block_ids,
            summarizer=summarizer,
            completion_kwargs=completion_kwargs,
            key_vault=key_vault,
        )

    def stream_turn(
        self,
        session_id: str,
        user_prompt: str,
        model: str,
        *,
        multi_model_enabled: bool = True,
        config: SessionConfig | None = None,
        completion_kwargs: dict[str, Any] | None = None,
        active_block_ids: list[str] | None = None,
        target_block_id: str | None = None,
        target_block_title: str | None = None,
        summarizer: SummarizerFn | None = None,
        key_vault: Any | None = None,
    ) -> Iterator[StreamChunk]:
        """
        Stream a turn token-by-token via LiteLLM (`stream=True`).
        On normal completion, commits the assistant turn (and optional artifact block).
        If interrupted mid-stream by a rate/provider error and `target_block_id` is set,
        persists a PARTIAL ArtifactBlock with its tail anchor so `handoff_block` can resume it.
        """
        cfg = self.ledger.ensure_session(session_id, config or self.default_config, model=None)
        attached_images = self._collect_attached_image_urls(session_id, active_block_ids)
        if is_image_model(model) or is_image_generation_prompt(
            user_prompt, has_attached_images=bool(attached_images)
        ):
            img_result = self.generate_image(
                session_id,
                user_prompt,
                model,
                active_block_ids=active_block_ids,
                key_vault=key_vault,
                target_block_id=target_block_id,
                target_block_title=target_block_title,
                completion_kwargs=completion_kwargs,
            )
            if img_result.content:
                yield StreamChunk(delta=img_result.content, model_used=img_result.model_used, done=False)
            yield StreamChunk(
                delta="",
                model_used=img_result.model_used,
                done=True,
                result=img_result,
                partial_block_id=img_result.artifact_block_id,
            )
            return

        prev_model = self.ledger.get_last_active_model(session_id)
        model_switched = prev_model is not None and prev_model != model

        prompt_tokens_est = count_message_tokens([{"role": "user", "content": user_prompt}], model)
        self.ledger.append_event(
            session_id,
            EventKind.CHAT_TURN,
            role="user",
            content=user_prompt,
            token_count=prompt_tokens_est,
            metadata={"model": model, "streaming": True},
        )

        slice_messages = self._build_artifact_slice_messages(
            session_id, model=model, cfg=cfg, active_block_ids=active_block_ids
        )
        packed_messages = self._pack_session_messages(session_id, slice_messages=slice_messages)
        budget = evaluate_budget(
            packed_messages,
            model,
            passthrough_limit=cfg.passthrough_token_limit,
            handoff_threshold_ratio=cfg.handoff_threshold_ratio,
            reserved_output_tokens=cfg.reserved_output_tokens,
            default_context_window=cfg.default_context_window,
        )

        compressed_spans = 0
        if budget.exceeds_handoff_threshold and cfg.auto_compress:
            compressions = self.compressor.compress_to_fit(
                session_id,
                model,
                cfg,
                extra_messages=slice_messages,
                summarizer=summarizer,
            )
            compressed_spans = len(compressions)
            if compressed_spans > 0:
                packed_messages = self._pack_session_messages(
                    session_id, slice_messages=slice_messages
                )
                budget = evaluate_budget(
                    packed_messages,
                    model,
                    passthrough_limit=cfg.passthrough_token_limit,
                    handoff_threshold_ratio=cfg.handoff_threshold_ratio,
                    reserved_output_tokens=cfg.reserved_output_tokens,
                    default_context_window=cfg.default_context_window,
                )

        if budget.exceeds_handoff_threshold:
            pause = self._handle_limit_pause(
                session_id=session_id,
                model=model,
                cfg=cfg,
                prompt_tokens=budget.prompt_tokens,
                limit_reason=LimitReason.CONTEXT_THRESHOLD,
                reason_text=(
                    f"Context reached {budget.prompt_tokens} tokens "
                    f"(threshold {budget.handoff_ceiling_tokens})."
                ),
                compressed_spans=compressed_spans,
            )
            yield StreamChunk(delta="", model_used=model, done=True, result=pause)
            return

        collected: list[str] = []
        kwargs = self._build_completion_kwargs(
            model, completion_kwargs, key_vault=key_vault
        )
        kwargs["stream"] = True

        try:
            stream = litellm.completion(
                model=model,
                messages=packed_messages,
                **kwargs,
            )
            for chunk in stream:
                delta_text = self._extract_stream_delta(chunk)
                if delta_text:
                    collected.append(delta_text)
                    yield StreamChunk(delta=delta_text, model_used=model, done=False)
        except AuthenticationError:
            pause = self._handle_auth_pause(
                model=model,
                prompt_tokens=budget.prompt_tokens,
                compressed_spans=compressed_spans,
            )
            yield StreamChunk(delta="", model_used=model, done=True, result=pause)
            return
        except Exception as exc:
            partial_text = "".join(collected)
            saved_block_id: str | None = None
            if target_block_id and partial_text:
                self.artifacts.save_block(
                    session_id,
                    target_block_id,
                    target_block_title or target_block_id,
                    partial_text,
                    status=BlockStatus.PARTIAL,
                    model_used=model,
                    tail_chars=cfg.tail_anchor_chars,
                    record_ref=True,
                )
                saved_block_id = target_block_id

            limit_reason = (
                LimitReason.RATE_OR_QUOTA_LIMIT
                if isinstance(exc, RateLimitError)
                else LimitReason.PROVIDER_ERROR
            )
            pause = self._handle_limit_pause(
                session_id=session_id,
                model=model,
                cfg=cfg,
                prompt_tokens=budget.prompt_tokens,
                limit_reason=limit_reason,
                reason_text=f"Stream interrupted on {model}: {exc}",
                compressed_spans=compressed_spans,
            )
            pause.content = partial_text
            yield StreamChunk(
                delta="",
                model_used=model,
                done=True,
                result=pause,
                partial_block_id=saved_block_id,
            )
            return

        full_text = "".join(collected)
        if not full_text.strip():
            full_text = f"({model} returned an empty response. Try retrying or switching models.)"
        completion_tokens = count_message_tokens(
            [{"role": "assistant", "content": full_text}],
            model,
        )
        if target_block_id:
            self.artifacts.save_block(
                session_id,
                target_block_id,
                target_block_title or target_block_id,
                full_text,
                status=BlockStatus.COMMITTED,
                model_used=model,
                tail_chars=cfg.tail_anchor_chars,
                record_ref=True,
            )

        self.ledger.append_event(
            session_id,
            EventKind.CHAT_TURN,
            role="assistant",
            content=full_text,
            token_count=completion_tokens,
            metadata={"model": model, "streaming": True},
        )
        self.ledger.set_last_active_model(session_id, model)

        route_reason = (
            f"model_switched_from_{prev_model}"
            if model_switched
            else "streaming_orchestrated_turn"
        )
        final_result = TurnResult(
            content=full_text,
            model_used=model,
            used_layer=True,
            reason=route_reason,
            prompt_tokens=budget.prompt_tokens,
            completion_tokens=completion_tokens,
            compressed_spans=compressed_spans,
        )
        yield StreamChunk(
            delta="",
            model_used=model,
            done=True,
            result=final_result,
            partial_block_id=target_block_id,
        )

    def handoff_block(
        self,
        session_id: str,
        block_id: str,
        target_model: str,
        *,
        source_model: str | None = None,
        continuation_instruction: str | None = None,
        mark_committed: bool = True,
        tail_chars: int = 400,
        completion_kwargs: dict[str, Any] | None = None,
        key_vault: Any | None = None,
    ) -> HandoffResult:
        """Hand off an in-progress artifact block to target_model for seamless continuation."""
        call_kwargs = self._build_completion_kwargs(
            target_model, completion_kwargs, key_vault=key_vault
        )
        return self.handoffs.execute_handoff(
            session_id,
            block_id,
            target_model,
            source_model=source_model,
            continuation_instruction=continuation_instruction,
            mark_committed=mark_committed,
            tail_chars=tail_chars,
            completion_kwargs=call_kwargs,
        )

    def _collect_attached_image_urls(
        self,
        session_id: str,
        active_block_ids: list[str] | None,
    ) -> list[str]:
        if not active_block_ids:
            return []
        urls: list[str] = []
        for bid in active_block_ids:
            blk = self.ledger.get_block(session_id, bid)
            if blk is not None and blk.image_data_url:
                urls.append(blk.image_data_url)
        return urls

    @staticmethod
    def _extract_image_from_completion(response: Any) -> tuple[str | None, str]:
        """Extract (image_data_url_or_url, caption_text) from a multimodal litellm.completion response."""
        choices = getattr(response, "choices", None)
        if choices is None and isinstance(response, dict):
            choices = response.get("choices")
        if not choices:
            return None, ""
        first = choices[0]
        msg = getattr(first, "message", None) if not isinstance(first, dict) else first.get("message")
        if msg is None:
            return None, ""

        image_url: str | None = None
        caption_parts: list[str] = []

        images = getattr(msg, "images", None) if not isinstance(msg, dict) else msg.get("images")
        if isinstance(images, list) and images:
            item = images[0]
            if isinstance(item, dict):
                nested = item.get("image_url")
                if isinstance(nested, dict) and nested.get("url"):
                    image_url = str(nested["url"])
                elif isinstance(nested, str):
                    image_url = nested
                elif item.get("b64_json"):
                    image_url = f"data:image/png;base64,{item['b64_json']}"
                elif item.get("url"):
                    image_url = str(item["url"])
            else:
                nested = getattr(item, "image_url", None)
                if nested is not None:
                    u = getattr(nested, "url", None) if not isinstance(nested, dict) else nested.get("url")
                    if u:
                        image_url = str(u)

        content = getattr(msg, "content", None) if not isinstance(msg, dict) else msg.get("content")
        if isinstance(content, list):
            for part in content:
                if isinstance(part, dict):
                    ptype = part.get("type")
                    if ptype == "text" and part.get("text"):
                        caption_parts.append(str(part["text"]))
                    elif ptype == "image_url" and not image_url:
                        iu = part.get("image_url")
                        if isinstance(iu, dict) and iu.get("url"):
                            image_url = str(iu["url"])
                        elif isinstance(iu, str):
                            image_url = iu
                    elif part.get("inline_data") and not image_url:
                        inl = part["inline_data"]
                        mime = inl.get("mime_type") or "image/png"
                        data = inl.get("data")
                        if data:
                            image_url = f"data:{mime};base64,{data}"
        elif isinstance(content, str) and content.strip():
            match = _DATA_IMAGE_URL_RE.search(content)
            if match and not image_url:
                image_url = match.group(1)
                cleaned = _DATA_IMAGE_URL_RE.sub("", content).strip()
                if cleaned:
                    caption_parts.append(cleaned)
            else:
                caption_parts.append(content.strip())

        return image_url, "\n".join(caption_parts).strip()

    def generate_image(
        self,
        session_id: str,
        prompt: str,
        model: str,
        *,
        active_block_ids: list[str] | None = None,
        target_block_id: str | None = None,
        target_block_title: str | None = None,
        completion_kwargs: dict[str, Any] | None = None,
        key_vault: Any | None = None,
    ) -> TurnResult:
        """Generate or edit an image (multimodal chat image models + litellm.image_generation) and save to Living Canvas."""
        cfg = self.ledger.ensure_session(session_id, self.default_config, model=None)
        vault = key_vault if key_vault is not None else self.key_vault
        attached_images = self._collect_attached_image_urls(session_id, active_block_ids)
        image_model = select_image_model_for(
            model,
            key_vault=vault,
            has_attached_images=bool(attached_images),
        )
        prompt_tokens = count_message_tokens([{"role": "user", "content": prompt}], image_model)

        self.ledger.append_event(
            session_id,
            EventKind.CHAT_TURN,
            role="user",
            content=prompt,
            token_count=prompt_tokens,
            metadata={"model": image_model, "image_generation": True},
        )

        # Build ordered image-capable candidates (auto-failover from Google free-tier limit: 0 -> OpenRouter image models)
        candidates: list[str] = [image_model]
        has_openrouter = bool(vault is not None and resolve_api_key_for_model(OPENROUTER_IMAGE_MODELS[0], vault))
        if has_openrouter:
            for or_img in OPENROUTER_IMAGE_MODELS:
                if or_img not in candidates:
                    candidates.append(or_img)

        image_url: str | None = None
        caption_text = ""
        last_error: str | None = None
        last_limit_reason = LimitReason.PROVIDER_ERROR
        used_model = image_model

        for cand in candidates:
            used_model = cand
            call_kwargs = self._build_completion_kwargs(
                cand, completion_kwargs, key_vault=vault
            )
            call_kwargs.pop("stream", None)

            # Path A: Multimodal chat image generation/editing (Gemini Flash Image & OpenRouter image models)
            if is_multimodal_chat_image_model(cand) or attached_images:
                content_parts: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
                for img_data_url in attached_images:
                    content_parts.append({"type": "image_url", "image_url": {"url": img_data_url}})
                try:
                    comp_resp = litellm.completion(
                        model=cand,
                        messages=[{"role": "user", "content": content_parts}],
                        modalities=["image", "text"],
                        **call_kwargs,
                    )
                    image_url, caption_text = self._extract_image_from_completion(comp_resp)
                    if image_url:
                        image_model = cand
                        break
                except AuthenticationError:
                    if cand == candidates[-1]:
                        return self._handle_auth_pause(model=cand, prompt_tokens=prompt_tokens)
                    last_error = f"Authentication error on {cand}"
                    last_limit_reason = LimitReason.PROVIDER_ERROR
                    continue
                except RateLimitError as exc:
                    last_error = str(exc)
                    last_limit_reason = LimitReason.RATE_OR_QUOTA_LIMIT
                    continue
                except Exception as exc:
                    err_str = str(exc)
                    last_error = err_str
                    low_err = err_str.lower()
                    if any(tok in low_err for tok in ("resource_exhausted", "limit: 0", "quota", "429")):
                        last_limit_reason = LimitReason.RATE_OR_QUOTA_LIMIT
                    else:
                        last_limit_reason = LimitReason.PROVIDER_ERROR
                    continue

            # Path B: Standard litellm.image_generation (Imagen / DALL-E for pure text-to-image)
            if not image_url and not attached_images and not cand.startswith("openrouter/"):
                img_gen_model = (
                    cand
                    if not is_multimodal_chat_image_model(cand)
                    else "gemini/imagen-3.0-generate-001"
                )
                gen_kwargs = self._build_completion_kwargs(
                    img_gen_model, completion_kwargs, key_vault=vault
                )
                gen_kwargs.pop("stream", None)
                try:
                    response = litellm.image_generation(
                        prompt=prompt,
                        model=img_gen_model,
                        **gen_kwargs,
                    )
                    data_items = getattr(response, "data", None)
                    if data_items is None and isinstance(response, dict):
                        data_items = response.get("data")
                    if data_items:
                        first = data_items[0]
                        b64 = getattr(first, "b64_json", None) if not isinstance(first, dict) else first.get("b64_json")
                        url = getattr(first, "url", None) if not isinstance(first, dict) else first.get("url")
                        if b64:
                            image_url = f"data:image/png;base64,{b64}"
                        elif url:
                            image_url = str(url)
                        if image_url:
                            image_model = img_gen_model
                            break
                except AuthenticationError:
                    if cand == candidates[-1]:
                        return self._handle_auth_pause(model=img_gen_model, prompt_tokens=prompt_tokens)
                    last_error = f"Authentication error on {img_gen_model}"
                    last_limit_reason = LimitReason.PROVIDER_ERROR
                    continue
                except RateLimitError as exc:
                    last_error = str(exc)
                    last_limit_reason = LimitReason.RATE_OR_QUOTA_LIMIT
                    continue
                except Exception as exc:
                    last_error = str(exc)
                    last_limit_reason = LimitReason.PROVIDER_ERROR
                    continue

        if not image_url:
            err_detail = last_error or caption_text or f"{used_model} did not return an image payload."
            pause = self._handle_limit_pause(
                session_id=session_id,
                model=used_model,
                cfg=cfg,
                prompt_tokens=prompt_tokens,
                limit_reason=last_limit_reason,
                reason_text=err_detail,
            )
            pause.content = humanize_provider_error(used_model, err_detail, limit_reason=last_limit_reason)
            return pause

        block_id = target_block_id or f"img-{uuid.uuid4().hex[:8]}"
        short_title = target_block_title or f"Generated Image — {prompt.strip()[:36]}"
        summary_text = (
            caption_text
            if caption_text
            else f"Generated image with **{image_model}** for prompt: {prompt.strip()}"
        )

        self.artifacts.save_block(
            session_id,
            block_id,
            short_title,
            summary_text,
            status=BlockStatus.COMMITTED,
            model_used=image_model,
            tail_chars=cfg.tail_anchor_chars,
            record_ref=True,
            mime_type="image/png",
            image_data_url=image_url,
        )
        self.ledger.append_event(
            session_id,
            EventKind.CHAT_TURN,
            role="assistant",
            content=summary_text,
            token_count=24,
            metadata={"model": image_model, "artifact_block_id": block_id, "has_image": True},
        )
        self.ledger.set_last_active_model(session_id, image_model)

        return TurnResult(
            content=summary_text,
            model_used=image_model,
            used_layer=True,
            reason="image_generation",
            prompt_tokens=prompt_tokens,
            completion_tokens=24,
            image_url=image_url,
            artifact_block_id=block_id,
        )

    def refine_block(
        self,
        session_id: str,
        block_id: str,
        instruction: str,
        *,
        model: str | None = None,
        completion_kwargs: dict[str, Any] | None = None,
        key_vault: Any | None = None,
    ) -> Any:
        """Apply a targeted refinement instruction to a single ArtifactBlock without touching other blocks."""
        cfg = self.ledger.ensure_session(session_id, self.default_config, model=None)
        block = self.ledger.get_block(session_id, block_id)
        if block is None:
            raise KeyError(f"ArtifactBlock '{block_id}' not found in session '{session_id}'.")

        target_model = (
            model
            or block.model_used
            or self.ledger.get_last_active_model(session_id)
            or "gemini/gemini-3.8-flash"
        )
        messages: list[dict[str, Any]] = [
            {
                "role": "system",
                "content": (
                    "You are refining a single artifact block inside a multi-model workspace. "
                    "Return ONLY the complete updated content for this block, preserving its format "
                    "and applying the user's requested change cleanly without extra commentary."
                ),
            }
        ]
        for ev in self.ledger.list_events(
            session_id, kinds={EventKind.PINNED_RULE, EventKind.ACTIVE_SPEC}, active_only=True
        ):
            tag = "[Pinned Rule]" if ev.kind == EventKind.PINNED_RULE else "[Active Spec]"
            messages.append({"role": "system", "content": f"{tag} {ev.content}"})

        messages.append(
            {
                "role": "user",
                "content": (
                    f"Target Block: {block.title} (id={block.block_id}, status={block.status.value})\n\n"
                    f"Current Content:\n<<<BLOCK>>>\n{block.content}\n<<<END_BLOCK>>>\n\n"
                    f"Refinement Instruction: {instruction}"
                ),
            }
        )

        call_kwargs = self._build_completion_kwargs(
            target_model, completion_kwargs, key_vault=key_vault
        )
        response = litellm.completion(
            model=target_model,
            messages=messages,
            **call_kwargs,
        )
        refined_content = (response.choices[0].message.content or "").strip() or block.content

        updated = self.artifacts.update_block(
            session_id,
            block_id,
            content=refined_content,
            model_used=target_model,
            tail_chars=cfg.tail_anchor_chars,
            record_ref=True,
        )
        self.ledger.set_last_active_model(session_id, target_model)
        return updated

    def _failover_from_passthrough(
        self,
        *,
        session_id: str,
        user_prompt: str,
        failed_model: str,
        history: list[Message],
        cfg: SessionConfig,
        limit_reason: LimitReason,
        completion_kwargs: dict[str, Any] | None,
        active_block_ids: list[str] | None,
        summarizer: SummarizerFn | None,
        key_vault: Any | None = None,
    ) -> TurnResult:
        """Promote passthrough history into the SQLite ledger and fail over to fallback_models."""
        for msg in history:
            kind = EventKind.PINNED_RULE if msg.role == "system" else EventKind.CHAT_TURN
            self.ledger.append_event(
                session_id,
                kind,
                role=msg.role,
                content=msg.content,
                token_count=count_message_tokens([msg.to_litellm()], failed_model),
                metadata={"promoted_from_passthrough": True},
            )
        self.ledger.append_event(
            session_id,
            EventKind.CHAT_TURN,
            role="user",
            content=user_prompt,
            token_count=count_message_tokens([{"role": "user", "content": user_prompt}], failed_model),
            metadata={"model": failed_model, "failover_trigger": limit_reason.value},
        )
        return self._execute_orchestrated_with_failover(
            session_id=session_id,
            primary_model=failed_model,
            prev_model=failed_model,
            model_switched=True,
            cfg=cfg,
            active_block_ids=active_block_ids,
            summarizer=summarizer,
            completion_kwargs=completion_kwargs,
            skip_primary=True,
            initial_limit_reason=limit_reason,
            key_vault=key_vault,
        )

    def _execute_orchestrated_with_failover(
        self,
        *,
        session_id: str,
        primary_model: str,
        prev_model: str | None,
        model_switched: bool,
        cfg: SessionConfig,
        active_block_ids: list[str] | None,
        summarizer: SummarizerFn | None,
        completion_kwargs: dict[str, Any] | None,
        skip_primary: bool = False,
        initial_limit_reason: LimitReason | None = None,
        key_vault: Any | None = None,
    ) -> TurnResult:
        candidates: list[str] = []
        if not skip_primary:
            candidates.append(primary_model)
        if cfg.auto_switch_on_limit and cfg.fallback_models:
            for fb in cfg.fallback_models:
                if fb != primary_model and fb not in candidates:
                    candidates.append(fb)

        last_limit_reason = initial_limit_reason or LimitReason.PROVIDER_ERROR
        last_reason_text = f"All candidate models exhausted starting from {primary_model}."
        last_prompt_tokens = 0
        total_compressed = 0

        for idx, candidate_model in enumerate(candidates):
            is_fallback = skip_primary or idx > 0
            slice_messages = self._build_artifact_slice_messages(
                session_id, model=candidate_model, cfg=cfg, active_block_ids=active_block_ids
            )
            packed_messages = self._pack_session_messages(session_id, slice_messages=slice_messages)

            budget = evaluate_budget(
                packed_messages,
                candidate_model,
                passthrough_limit=cfg.passthrough_token_limit,
                handoff_threshold_ratio=cfg.handoff_threshold_ratio,
                reserved_output_tokens=cfg.reserved_output_tokens,
                default_context_window=cfg.default_context_window,
            )

            if budget.exceeds_handoff_threshold and cfg.auto_compress:
                compressions = self.compressor.compress_to_fit(
                    session_id,
                    candidate_model,
                    cfg,
                    extra_messages=slice_messages,
                    summarizer=summarizer,
                )
                total_compressed += len(compressions)
                if compressions:
                    packed_messages = self._pack_session_messages(
                        session_id, slice_messages=slice_messages
                    )
                    budget = evaluate_budget(
                        packed_messages,
                        candidate_model,
                        passthrough_limit=cfg.passthrough_token_limit,
                        handoff_threshold_ratio=cfg.handoff_threshold_ratio,
                        reserved_output_tokens=cfg.reserved_output_tokens,
                        default_context_window=cfg.default_context_window,
                    )

            last_prompt_tokens = budget.prompt_tokens
            if budget.exceeds_handoff_threshold:
                last_limit_reason = LimitReason.CONTEXT_THRESHOLD
                last_reason_text = (
                    f"Context reached {budget.prompt_tokens} tokens "
                    f"(threshold {budget.handoff_ceiling_tokens}) on {candidate_model}."
                )
                continue

            call_kwargs = self._build_completion_kwargs(
                candidate_model, completion_kwargs, key_vault=key_vault
            )
            try:
                response = litellm.completion(
                    model=candidate_model,
                    messages=packed_messages,
                    **call_kwargs,
                )
            except RateLimitError as exc:
                last_limit_reason = LimitReason.RATE_OR_QUOTA_LIMIT
                last_reason_text = f"Rate/quota limit reached on {candidate_model}: {exc}"
                continue
            except AuthenticationError:
                return self._handle_auth_pause(
                    model=candidate_model,
                    prompt_tokens=budget.prompt_tokens,
                    compressed_spans=total_compressed,
                )
            except Exception as exc:
                last_limit_reason = LimitReason.PROVIDER_ERROR
                last_reason_text = f"Provider error on {candidate_model}: {exc}"
                continue

            reply_text = response.choices[0].message.content or ""
            usage = getattr(response, "usage", None)
            completion_tokens = int(getattr(usage, "completion_tokens", 0) or 0)

            self.ledger.append_event(
                session_id,
                EventKind.CHAT_TURN,
                role="assistant",
                content=reply_text,
                token_count=completion_tokens,
                metadata={
                    "model": candidate_model,
                    "fallback_from": primary_model if is_fallback else None,
                },
            )
            self.ledger.set_last_active_model(session_id, candidate_model)

            if is_fallback:
                route_reason = f"auto_fallback_from_{primary_model}"
            elif model_switched:
                route_reason = f"model_switched_from_{prev_model}"
            elif budget.within_passthrough_limit:
                route_reason = "multi_model_orchestrated_passthrough"
            else:
                route_reason = "multi_model_orchestrated_large_context"

            return TurnResult(
                content=reply_text,
                model_used=candidate_model,
                used_layer=True,
                reason=route_reason,
                prompt_tokens=budget.prompt_tokens,
                completion_tokens=completion_tokens,
                compressed_spans=total_compressed,
                fallback_from=primary_model if is_fallback else None,
            )

        return self._handle_limit_pause(
            session_id=session_id,
            model=candidates[-1] if candidates else primary_model,
            cfg=cfg,
            prompt_tokens=last_prompt_tokens,
            limit_reason=last_limit_reason,
            reason_text=last_reason_text,
            compressed_spans=total_compressed,
        )

    @staticmethod
    def _extract_stream_delta(chunk: Any) -> str:
        """Extract delta text from either LiteLLM ModelResponse chunks or dict chunks."""
        choices = getattr(chunk, "choices", None)
        if choices is None and isinstance(chunk, dict):
            choices = chunk.get("choices")
        if not choices:
            return ""
        first = choices[0]
        delta = getattr(first, "delta", None)
        if delta is None and isinstance(first, dict):
            delta = first.get("delta")
        if delta is None:
            return ""
        content = getattr(delta, "content", None)
        if content is None and isinstance(delta, dict):
            content = delta.get("content")
        return content or ""

    def _build_artifact_slice_messages(
        self,
        session_id: str,
        *,
        model: str,
        cfg: SessionConfig,
        active_block_ids: list[str] | None,
    ) -> list[dict[str, Any]]:
        if not active_block_ids:
            return []
        slices = self.artifacts.build_context_slices(
            session_id,
            block_ids=active_block_ids,
            max_tokens_per_block=cfg.max_artifact_slice_tokens,
            model=model,
        )
        return [
            {"role": "system", "content": self.artifacts.format_slice_for_prompt(s)}
            for s in slices
        ]

    def _pack_session_messages(
        self,
        session_id: str,
        *,
        slice_messages: list[dict[str, Any]] | None = None,
    ) -> list[dict[str, Any]]:
        active_events = self.ledger.list_events(session_id, active_only=True)
        packed_messages: list[dict[str, Any]] = []
        timeline: list[LedgerEvent] = []

        for ev in active_events:
            if ev.kind == EventKind.PINNED_RULE:
                packed_messages.append({"role": "system", "content": f"[Pinned Rule] {ev.content}"})
            elif ev.kind == EventKind.ACTIVE_SPEC:
                packed_messages.append({"role": "system", "content": f"[Active Spec] {ev.content}"})
            elif ev.kind in (EventKind.CHAT_TURN, EventKind.SPAN_SUMMARY):
                timeline.append(ev)

        if slice_messages:
            packed_messages.extend(slice_messages)

        timeline.sort(
            key=lambda e: (
                e.span_start if e.kind == EventKind.SPAN_SUMMARY and e.span_start is not None else e.seq,
                e.seq,
            )
        )
        for ev in timeline:
            packed_messages.append({"role": ev.role, "content": ev.content})

        return packed_messages

    def _handle_limit_pause(
        self,
        *,
        session_id: str,
        model: str,
        cfg: SessionConfig,
        prompt_tokens: int,
        limit_reason: LimitReason,
        reason_text: str,
        compressed_spans: int = 0,
    ) -> TurnResult:
        actions = ["upgrade_or_add_quota", "switch_model"]
        if cfg.auto_switch_on_limit and cfg.fallback_models:
            actions.insert(0, f"auto_fallback:{cfg.fallback_models[0]}")

        return TurnResult(
            content="",
            model_used=model,
            used_layer=True,
            reason=reason_text,
            prompt_tokens=prompt_tokens,
            limit_reached=True,
            limit_reason=limit_reason,
            suggested_actions=actions,
            compressed_spans=compressed_spans,
        )

    @staticmethod
    def _handle_auth_pause(
        *,
        model: str,
        prompt_tokens: int,
        compressed_spans: int = 0,
    ) -> TurnResult:
        provider = infer_provider_from_model(model) or "this provider"
        return TurnResult(
            content="",
            model_used=model,
            used_layer=True,
            reason=(
                f"Authentication needed for {provider} ({model}). "
                f"Connect {provider} in Accounts or switch to another model or local Ollama."
            ),
            prompt_tokens=prompt_tokens,
            limit_reached=True,
            limit_reason=LimitReason.PROVIDER_ERROR,
            suggested_actions=[
                f"connect_account:{provider}",
                "switch_model",
                "use_local_ollama",
            ],
            compressed_spans=compressed_spans,
        )
