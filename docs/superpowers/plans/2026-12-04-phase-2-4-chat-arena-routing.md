# Phases 2–4 Hardening Plan (Chat Core, Arena & Smart Routing)

> **Branch:** `feat/phase-2-4-chat-arena-routing`
> **Workflow:** Plan -> Tests (TDD) -> Implement -> Verify (`tsc --noEmit`, `npm test`, `npm run build`, Chrome DevTools live checks)

## File-Touch Plan

### Dependencies & Schema
- `package.json`: Add `shiki`, `dompurify`, `@types/dompurify` for TextMate syntax highlighting and strict HTML/SVG XSS sanitization.
- `supabase/migrations/0007_phase2_4_hardening.sql`: Add `status` (`'streaming' | 'complete' | 'stopped'`) column and index on `public.messages` for resumable stream recovery; ensure `arena_evals` supports `models` array metadata cleanly.
- `src/types/database.ts` & `src/types/ai.ts`: Add `status`, `toolCalls`, `resolvedModel`, `startedAt` to message/SSE types; add `columnId`, `tokens`, `costUsd`, `error` fields to `CompareSSEEvent`; add `securityScan` metadata on upload responses and `long_doc` / `web_search` intents to `SmartRouteIntent`.

### Phase 2: Chat Core, Branching & Ultra-Low-Latency Streaming
- `src/lib/db/queries.ts`:
  - Add `getThreadContextSnapshot` (slim column fetch for concurrent pre-stream `Promise.all`).
  - Extend `saveThreadMessage` and add `upsertStreamingMessage` / `updateMessageMetadata` / `listThreadMessages` / `deleteThreadMessage` to persist `status`, `parent_message_id`, `branch_index`, `feedback_rating`, `feedback_reason`, `reasoning_text`, `reasoning_ms`, `routed_from`, `routing_reason`, `tool_calls`, `latency_ms`, `cost_usd`.
  - Add `saveArenaEval` / `listArenaEvals` and `listRoutingLogs` for Phases 3 & 4 persistence.
- `src/app/api/chat/route.ts`:
  - Execute `auth()`, `req.json()`, cached `ensureUserBootstrap()`, cached BYOK key pre-resolution (`resolveProviderApiKey`), and slim thread context fetch concurrently via `Promise.all`.
  - Emit immediate byte-0 SSE metadata frame (`{ type: "meta", threadId, modelId, requestedModelId, resolvedModel, routingReason, startedAt, ... }`) with `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`.
  - Propagate `req.signal` via linked `AbortController` directly to upstream LLM fetch (`streamWithFallback`).
  - Persist resumable assistant chunks every 1.5s (`status: 'streaming'`), finalize `status: 'complete'` on finish, or save partial text with `status: 'stopped'` on abort.
  - Emit structured `tool_call` SSE events for Web Search, RAG hits, and Canvas extractions.
- `src/app/api/messages/route.ts` (new):
  - `GET /api/messages?threadId=...` for resumable stream & branch recovery on page refresh.
  - `PATCH /api/messages` for persisting message feedback (`up`/`down` + reason), pin state, or branch selection.
  - `DELETE /api/messages?id=...` for deleting persisted messages.
- `src/lib/security/sanitize.ts`:
  - Add `sanitizeHtmlWithDomPurify` & `sanitizeSvgWithDomPurify` backed by DOMPurify (`ALLOW_UNKNOWN_PROTOCOLS: false`, strict tag/attribute allowlist) for KaTeX, Mermaid SVG, and rendered HTML/Markdown.
- `src/components/chat/CodeBlockCard.tsx`:
  - Upgrade to **Shiki** (`shiki/core` + `createJavaScriptRegexEngine`) with dynamic language/theme loading (`github-dark` / `github-light`), language header, 1-click Copy, Open in Canvas, and line numbers when `lines.length > 10`, with DOMPurify sanitization.
- `src/components/chat/MarkdownRenderer.tsx` & `src/components/chat/MermaidBlock.tsx`:
  - Pass KaTeX HTML and Mermaid SVG (`securityLevel: 'strict'`) through DOMPurify sanitization; add GFM task lists, strikethrough, and horizontal rules.
- `src/components/chat/ToolCallCards.tsx` (new) & `src/components/chat/MessageCard.tsx`:
  - Add structured **Tool-Call Cards** (Web Search sources/citations, Canvas updates, file RAG hits).
  - Persist thumbs up/down feedback (with optional reason) and branching (`parent_message_id` / `branch_index`) through store + `/api/messages`.
  - Enhance `"Try with another model"` on routed replies with quick swap + model selector dropdown.
- `src/components/chat/MessageStream.tsx` & `src/components/chat/ThreadStage.tsx`:
  - Isolate ~30fps rAF buffered streaming into `StreamingBubble` via a dedicated lightweight subscription/coalescer so completed `React.memo` `MessageCard` siblings never re-render per chunk.
  - Hydrate thread messages on refresh (recovering `'streaming'` / `'stopped'` partial replies) and show a Compare-specific empty state when `mode === 'compare'`.
- `src/lib/security/upload-guard.ts` (new), `src/lib/ai/rag.ts`, `src/app/api/upload/route.ts`:
  - Add MIME magic-byte verification (PNG, JPEG, WEBP, PDF, DOCX ZIP/OOXML, UTF-8 text/CSV/code), 25MB limit, filename sanitization, VirusTotal v3 scan hook when `VIRUSTOTAL_API_KEY` is configured with explicit fallback report.
  - Add DOCX (`word/document.xml` via Node `zlib.inflateRawSync`) and code file support (`.ts`, `.tsx`, `.js`, `.jsx`, `.py`, `.json`, `.sql`, `.css`, `.html`, `.yml`, `.yaml`, `.sh`, `.go`, `.rs`, etc.).
- `src/components/chat/UnifiedComposer.tsx`:
  - Add debounced per-thread `localStorage` draft autosave (`looma-draft:<threadKey>`), clipboard paste (`onPaste`) for images & files, removable image thumbnails, and inline capability warnings for both vision images and PDF attachments on non-multimodal models.

### Phase 3: Parallel Compare / Arena Mode
- `src/app/api/compare/route.ts`:
  - Emit multiplexed `columnId`-tagged SSE frames (`columnId`, `modelId`, `delta`, `latencyMs`, `tokens`, `costUsd`, `error`) across up to 4 isolated `Promise.allSettled` streams so a 429/error in one column never interrupts siblings.
- `src/app/api/compare/eval/route.ts` (new):
  - `GET` & `POST` endpoints to persist and hydrate Arena votes, Judge scores, and named lineups in Supabase `arena_evals` (and Arize AX if configured).
- `src/components/compare/SplitArenaView.tsx` & `src/components/shell/ModelPickerPopover.tsx`:
  - Enforce explicit `Pick up to 4 (2/4)` counter disabling extra checkboxes once 4 models are selected.
  - Wire vote/judge persistence to `/api/compare/eval`, keep synced scrolling, expand, blind mode, diff view, summary bar, export MD/CSV, and personal Leaderboard drawer.

### Phase 4: Smart Routing Transparency & Wide Model Picker
- `src/lib/ai/registry.ts`, `src/lib/ai/orchestrator.ts`, `src/lib/ai/router.ts`:
  - Expand task-type detection to explicitly cover `code` (`deep_coding`), `vision` (`vision_multimodal`), `long_doc`, `web_search`, `research_proof`, and `quick_qa` across all 4 routing policies (`Best Quality`, `Fastest`, `Cheapest`, `Privacy-First`).
  - Format crisp fallback notices (`Switched to <Model> — primary model rate-limited` / error reason) and propagate rate-limit state cleanly.
- `src/app/api/routing-logs/route.ts` (new) & `src/components/shell/ModelPickerPopover.tsx` & `src/components/chat/ErrorFallbackBanner.tsx`:
  - Hydrate persistent `routing_logs` into the Routing Log view with cost saved vs flagship baseline.
  - Ensure `~480px` (`max-w-[92vw]`) opaque Model Picker with zero description truncation, `Fast` capability badge, relative price tiers (`$`, `$$`, `$$$`), accessible icon+text status pills, and unified custom/local OpenAI-compatible adapter support.

### Tests
- `src/lib/security/__tests__/upload-guard.test.ts`: Magic-byte verification, filename sanitization, 25MB limit, VirusTotal fallback reporting, DOCX extraction.
- `src/lib/security/__tests__/sanitize.test.ts`: DOMPurify XSS scrubbing for `<script>`, `onerror`, `javascript:` links, SVG payloads.
- `src/lib/ai/__tests__/stream-coalescer.test.ts` & `src/app/api/chat/__tests__/route.test.ts`: Byte-0 `meta` frame (`resolvedModel`, `startedAt`), concurrent pre-stream `Promise.all`, `AbortSignal` partial persistence (`status: 'stopped'`), resumable `'streaming'` status recovery.
- `src/app/api/compare/__tests__/route.test.ts`: Partial failure (`429` in one column does not halt siblings), `columnId` + `latencyMs` + `tokens` + `costUsd` SSE frames, `arena_evals` persistence.
- `src/lib/ai/__tests__/router.test.ts` & `src/lib/ai/__tests__/sprint2RoutingAndCompare.test.ts`: `long_doc` / `web_search` task detection, policy selection, fallback chain notice, 4-model cap disabling extra checkboxes.
- `src/components/chat/__tests__/MessageCard.test.tsx`, `UnifiedComposer.test.tsx`, `ModelPickerPopover.test.tsx`: Tool-call cards, Shiki code blocks (`>10` lines), clipboard paste thumbnails, PDF capability warning, wide picker price tiers & `4/4` checkbox disable.
