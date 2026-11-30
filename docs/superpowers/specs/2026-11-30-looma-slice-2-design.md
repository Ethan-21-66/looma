# Looma Slice 2 Design Document

**Date:** 2026-11-30  
**Target Directory:** `/Users/saksham/Switchyard/looma/`  
**Scope:** Slice 2 — Multi-Model Streaming Router, Automatic Fallback & Context Handoff

## 1. Intent & Goals
Slice 2 turns Looma's 3-pane workspace shell into an interactive, resilient multi-model AI chat workspace:
- **Unified Model Registry & Router (`src/lib/ai/registry.ts`, `src/lib/ai/router.ts`):** Uses Vercel AI SDK (`ai`, `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/openai-compatible` for OpenRouter) with dynamic per-request API key resolution (decrypted BYOK key from `user_api_keys` -> platform env var -> deterministic local mock stream when no live keys exist). Automatically fails over through `MODEL_FALLBACK_CHAINS` if the primary provider errors or rate-limits before streaming tokens, emitting `fallbackUsed` metadata.
- **Lossless Context Handoff (`src/lib/ai/handoff.ts`, `src/app/api/handoff/route.ts`):** Generates and updates a structured JSON ledger (`goal`, `decisions`, `constraints`, `currentState`, `openQuestions`, `lastModelId`, `updatedAt`) when `active_model` changes mid-thread, persists it to `threads.handoff_summary`, and injects it into subsequent system prompts.
- **SSE Chat Endpoint & Rate Limiting (`src/app/api/chat/route.ts`, `src/lib/security/rate-limit.ts`, `src/lib/security/encryption.ts`):** Streams Server-Sent Events (`meta`, `delta`, `usage`, `error`, `done`), forwards `req.signal` for client abort, enforces per-user sliding-window request/token limits, and persists threads/messages via Supabase or local fallback store.
- **Interactive Chat UI (`src/components/chat/*`, `src/components/shell/*`, `src/stores/useWorkspaceStore.ts`):** `MessageStream`, `MessageCard` (model badge, copy, token/fallback badge, "Regenerate with..." selector), `ErrorFallbackBanner`, enhanced `UnifiedComposer` (stop-streaming button, Enter-to-send), and wired `TopBar` + `LeftRail` thread management.

## 2. Key Architectural Decisions
1. **Dynamic Provider Resolution & Safe Offline Fallback:** Every provider factory (`createGoogleGenerativeAI`, `createAnthropic`, `createOpenAI`, `createOpenAICompatible`) accepts the resolved API key at request time. Placeholder keys (`AIza...`, `sk-or-...`) are treated as unconfigured so local dev never fails with unhandled provider key errors.
2. **Pre-First-Token Automatic Fallback:** `streamWithFallback()` probes the primary model and catches errors before emitting the first text chunk (rate limits, auth failures, network/5xx). Once tokens start streaming or if all live providers fail, it cleanly falls back or emits a structured error event.
3. **Structured Handoff Ledger:** Uses `generateText` with `Output.object({ schema })` (via `zod`) when a live key is available, or deterministic structured extraction in local/mock mode so mid-thread model switching always succeeds offline and online.
4. **Client State & Streaming Lifecycle:** `useWorkspaceStore` tracks live threads, per-thread messages, handoff summaries, streaming state (`isStreaming`, `activeAbortController`), and fallback notices, hydrating from `localStorage` safely without SSR mismatches.
