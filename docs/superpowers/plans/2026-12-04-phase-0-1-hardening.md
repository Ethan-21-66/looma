# Looma Phase 0 & Phase 1 Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden Looma's server cache, parallel API routing, structured telemetry, consolidated schema, collision-free TopBar/popovers, disabled states, and account/usage trust signals without altering its Obsidian Studio / Warm Paper visual identity.

**Architecture:** Extract bounded 60s TTL LRU caches into `src/lib/server/runtime-cache.ts`, add non-blocking model call tracing in `src/lib/telemetry/tracer.ts`, consolidate database extensions into a single idempotent RLS-enforced SQL migration, lock the CSS `z-index` scale and opaque surface elevation in `globals.css` / UI primitives, and polish `TopBar`, `ModelPickerPopover`, `LeftRail`, `UnifiedComposer`, and `MediaGeneratorForm`.

**Tech Stack:** Next.js 16.4.6 (`cacheComponents: true`), React 19.3, TypeScript, Tailwind CSS v4, `@base-ui/react`, Zustand 5, Clerk v7, Supabase Postgres/pgvector/RLS, `@google/genai`, AI SDK 7, `@sentry/nextjs`, Vitest.

**Spec:** User hardening specification (Steps 0–1) & project rules (`GEMINI.md`).

## Global Constraints
- Obsidian Studio dark (`#0A0B0D` canvas, `#111317` surface, `#181B20` subtle, `#F3F2EE` primary text, `#FF5630` accent) and Warm Studio Paper light (`#F6F5F0` canvas, `#FFFFFF` surface, `#EFECE6` subtle, `#141413` primary text, `#E04422` accent).
- Single `z-index` scale: `base: 0`, `sticky: 20`, `drawer: 30`, `popover: 40`, `modal: 50`, `tour: 60`, `toast: 70`.
- Zero secrets or `SUPABASE_SERVICE_ROLE_KEY` in client bundles/logs; strict RLS (`public.requesting_user_id()`); AES-256-GCM BYOK encryption with masked `keyHint` only.
- Parallel `Promise.all` pre-stream setup; throttled ~30fps Zustand updates; explicit Supabase column projections (never `select('*')`); active model catalog + `normalizeModelId()`.
- Dedicated branch `feat/phase-0-1-foundation`; no remote pushes without user approval.

## Review Focus
- Existing `0005_context_params.sql` collision vs new migration file (`0006_roadmap_10_10_core.sql` or replacing `0005_context_params.sql`).
- Cache invalidation race when saving/deleting BYOK keys immediately before `/api/chat` or `/api/providers/test`.
- Non-blocking telemetry failure (Supabase offline / Arize env absent) must never fail or delay SSE streaming.
- TopBar centered segmented tabs colliding with Model Selector when Canvas opens at `1024px`.
- `0%` context bar rendering 4% fill (`Math.max(4, 0)`) or `NaN` width on empty threads.

---

### Task 1: Unified 60s Server Runtime Cache (`src/lib/server/runtime-cache.ts`)

**Files:**
- Create: `src/lib/server/runtime-cache.ts`
- Modify: `src/lib/db/queries.ts`
- Test: `src/lib/server/__tests__/runtime-cache.test.ts`

- [ ] **Step 1:** Write failing unit tests in `src/lib/server/__tests__/runtime-cache.test.ts` verifying 60s TTL LRU hits/expiry and explicit key/profile/workspace invalidation helpers (`invalidateUserApiKeyCache`, `invalidateUserBootstrapCache`, `invalidateCustomProviderCaches`, `invalidateProfilePrefsCache`).
- [ ] **Step 2:** Run `npx vitest run src/lib/server/__tests__/runtime-cache.test.ts` and confirm initial failure.
- [ ] **Step 3:** Implement `src/lib/server/runtime-cache.ts` exporting typed 60s LRU caches and invalidation helpers; update `src/lib/db/queries.ts` to consume them.
- [ ] **Step 4:** Run `npx vitest run src/lib/server/__tests__/runtime-cache.test.ts` and confirm PASS.

### Task 2: Structured Telemetry Tracer & Sentry Integration (`src/lib/telemetry/tracer.ts`)

**Files:**
- Create: `src/lib/telemetry/tracer.ts`
- Modify: `src/lib/db/queries.ts`, `src/app/api/chat/route.ts`, `src/app/api/compare/route.ts`, `src/app/global-error.tsx`
- Test: `src/lib/telemetry/__tests__/tracer.test.ts`

- [ ] **Step 1:** Write failing unit tests in `src/lib/telemetry/__tests__/tracer.test.ts` asserting `traceModelCall` captures latency/tokens/cost/baseline savings without blocking or throwing when telemetry sinks fail, scrubs API keys, and calls Arize OTLP only when env vars exist.
- [ ] **Step 2:** Run test and verify FAIL.
- [ ] **Step 3:** Implement `src/lib/telemetry/tracer.ts` + non-blocking `insertRoutingLogAsync` in `queries.ts`, wire post-stream flush in `/api/chat` and `/api/compare`, and update `src/app/global-error.tsx` to Obsidian Studio `#0A0B0D` / `#FF5630` tokens.
- [ ] **Step 4:** Re-run telemetry & API route tests and confirm PASS.

### Task 3: Parallelize Remaining API Waterfalls & Schema Migration

**Files:**
- Create: `supabase/migrations/0006_roadmap_10_10_core.sql` *(or replace `0005_context_params.sql` with `0005_roadmap_10_10_core.sql` per user decision)*
- Modify: `src/types/database.ts`, `src/lib/db/queries.ts`, `src/app/api/keys/route.ts`, `src/app/api/upload/route.ts`, `src/app/api/threads/route.ts`, `src/app/api/workspaces/route.ts`, `src/app/api/models/route.ts`, `src/app/api/health/route.ts`
- Test: `src/app/api/__tests__/parallel-routes.test.ts`

- [ ] **Step 1:** Write tests covering parallel upload/keys handling, strict thread/message column subsets (zero `select('*')`), key masking on GET `/api/keys`, and `auth.mode` (`clerk-live` vs `clerk-dev`) in `/api/health`.
- [ ] **Step 2:** Author idempotent migration with strict `public.requesting_user_id()` RLS on `threads`, `messages`, `prompt_presets`, `arena_evals`, `routing_logs`, and `studio_jobs`, plus composite indexes.
- [ ] **Step 3:** Update `src/types/database.ts`, replace `#6366F1` defaults with `#E04422`, remove remaining sequential `await` chains in API routes/queries, and update catalog strings in `src/app/layout.tsx`, `src/components/shell/FeatureTour.tsx`, and `src/stores/useWorkspaceStore.ts`.
- [ ] **Step 4:** Run Vitest suite and verify PASS.

### Task 4: Phase 1 Z-Index Scale, Opaque Popovers, TopBar Collision & Trust Polish

**Files:**
- Modify: `src/app/globals.css`, `src/app/layout.tsx`, `src/components/ui/popover.tsx`, `src/components/ui/dropdown-menu.tsx`, `src/components/ui/dialog.tsx`, `src/components/ui/sheet.tsx`, `src/components/shell/TopBar.tsx`, `src/components/shell/ModelPickerPopover.tsx`, `src/components/shell/LeftRail.tsx`, `src/components/shell/FeatureTour.tsx`, `src/components/shell/LivingCanvas.tsx`, `src/components/shell/WorkspaceShell.tsx`, `src/components/chat/MessageStream.tsx`, `src/components/chat/SlashCommandMenu.tsx`, `src/components/chat/UnifiedComposer.tsx`, `src/components/studio/MediaGeneratorForm.tsx`
- Test: `src/components/shell/__tests__/WorkspaceShell.test.tsx`, `src/components/sprint3/__tests__/Sprint3Features.test.tsx`

- [ ] **Step 1:** Update/add component assertions for: single `z-index` classes (`z-20`, `z-30`, `z-40`, `z-50`, `z-[60]`, `z-[70]`), opaque `bg-[var(--bg-surface)]`, compact icon-only Model Selector when `isCanvasOpen` or tight viewport, `0%` empty context progress bar, neutral gray disabled Send/Generate states, and tooltip + `aria-label` presence on icon-only buttons.
- [ ] **Step 2:** Apply CSS tokens (`globals.css`), UI primitives, TopBar/ModelPickerPopover compact collapse, `0%` context bar fix, disabled neutral gray styles, LeftRail header cleanup, and accessible tooltips.
- [ ] **Step 3:** Run `npx tsc --noEmit`, `npm test`, `npm run lint`, and `npm run build` and verify 0 errors.
- [ ] **Step 4:** Dispatch browser checks across `1440px`, `1024px` (Canvas open/closed), and `390px` viewports (zero overlap, zero popover bleed-through, zero console errors) and run specialist custom agents (`ui-reviewer`, `a11y-auditor`, `security-reviewer`, `cost-quality-auditor`, `qa-tester`) before committing on `feat/phase-0-1-foundation`.
