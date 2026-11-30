# Looma Slice 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Looma Slice 2 — Multi-Model Streaming Router, Automatic Fallback, Context Handoff, Per-User Rate Limiting, `/api/chat` + `/api/handoff`, and Interactive Chat UI.

**Architecture:** Vercel AI SDK (`ai` + `@ai-sdk/*`) powers dynamic BYOK/env provider streaming behind a fallback-capable router (`streamWithFallback`), paired with SSE `ReadableStream` responses in `/api/chat`, structured JSON context handoff (`Output.object`) in `/api/handoff`, sliding-window rate limiting, and Zustand-coordinated interactive chat components.

**Tech Stack:** Next.js 16, React 19, TypeScript (`strict: true`), Vercel AI SDK (`ai`, `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/openai-compatible`), `zod`, Zustand v5, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-30-looma-slice-2-design.md`

---

### Task 1: Install AI SDK Packages & Security Primitives

**Files:**
- Modify: `package.json`
- Create: `src/lib/security/encryption.ts`, `src/lib/security/rate-limit.ts`
- Test: `src/lib/security/__tests__/rate-limit.test.ts`, `src/lib/security/__tests__/encryption.test.ts`

- [ ] **Step 1:** Install `ai`, `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/openai-compatible`, and `zod`.
- [ ] **Step 2:** Write failing Vitest tests for `encryption.ts` (AES-256-GCM round-trip + invalid auth tag rejection) and `rate-limit.ts` (per-user request/token quota enforcement, window reset).
- [ ] **Step 3:** Implement `src/lib/security/encryption.ts` and `src/lib/security/rate-limit.ts` and verify tests pass.

### Task 2: Model Registry Enhancement, Router & Automatic Fallback

**Files:**
- Modify: `src/types/ai.ts`, `src/lib/ai/registry.ts`, `src/lib/db/queries.ts`
- Create: `src/lib/ai/router.ts`
- Test: `src/lib/ai/__tests__/router.test.ts`

- [ ] **Step 1:** Write failing Vitest tests for `router.ts`: BYOK vs env vs mock fallback resolution, automatic failover when primary provider throws/rate-limits (`fallbackUsed: true`), and abort signal propagation.
- [ ] **Step 2:** Extend `src/lib/db/queries.ts` with thread/message/BYOK key helpers (supporting both live Supabase and local fallback).
- [ ] **Step 3:** Implement `src/lib/ai/router.ts` using AI SDK providers + deterministic mock stream fallback, and verify tests pass.

### Task 3: Lossless Context Handoff & `/api/handoff` + `/api/chat`

**Files:**
- Create: `src/lib/ai/handoff.ts`, `src/app/api/handoff/route.ts`, `src/app/api/chat/route.ts`
- Test: `src/lib/ai/__tests__/handoff.test.ts`, `src/app/api/chat/__tests__/route.test.ts`

- [ ] **Step 1:** Write failing Vitest tests for `handoff.ts` (ledger schema validation, deterministic compaction, system prompt injection formatting) and `/api/chat` (SSE event stream `meta`/`delta`/`usage`/`done`, rate limit `429`, abort handling).
- [ ] **Step 2:** Implement `src/lib/ai/handoff.ts`, `src/app/api/handoff/route.ts`, and `src/app/api/chat/route.ts`.
- [ ] **Step 3:** Run Vitest tests and verify PASS.

### Task 4: Interactive Chat UI, Store Integration & Shell Wiring

**Files:**
- Modify: `src/stores/useWorkspaceStore.ts`, `src/components/shell/TopBar.tsx`, `src/components/shell/LeftRail.tsx`, `src/components/chat/UnifiedComposer.tsx`, `src/app/(workspace)/page.tsx`, `src/app/(workspace)/c/[threadId]/page.tsx`
- Create: `src/components/chat/MessageCard.tsx`, `src/components/chat/MessageStream.tsx`, `src/components/chat/ErrorFallbackBanner.tsx`
- Test: `src/components/chat/__tests__/MessageCard.test.tsx`

- [ ] **Step 1:** Write failing Vitest test for `MessageCard` (model badge, copy button, fallback/token badge, "Regenerate with..." trigger).
- [ ] **Step 2:** Update `useWorkspaceStore.ts` to manage threads, messages, handoff ledgers, streaming/abort controller, and SSE client consumption (`sendMessage`, `stopStreaming`, `regenerateMessage`, `switchModelWithHandoff`, `createThread`).
- [ ] **Step 3:** Build `MessageCard.tsx`, `MessageStream.tsx`, `ErrorFallbackBanner.tsx`, enhance `UnifiedComposer.tsx` with stop-streaming button, and wire `TopBar`, `LeftRail`, `(workspace)/page.tsx`, and `c/[threadId]/page.tsx`.
- [ ] **Step 4:** Verify all Vitest tests pass.

### Task 5: Slice 2 Verification Gate

- [ ] **Step 1:** Run `npx tsc --noEmit`, `npx vitest run`, `npm run lint`, and `npm run build`.
- [ ] **Step 2:** Start server on port 3000 and inspect live streaming replies, model switching/handoff, and console/network health via the browser subagent.
