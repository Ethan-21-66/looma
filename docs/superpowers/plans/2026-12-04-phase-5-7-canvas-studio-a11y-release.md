# Looma Phases 5, 6 & 7 Hardening & Release Plan

**Branch:** `feat/phase-5-7-canvas-studio-a11y-release`
**Date:** 2026-12-04
**Workflow:** Plan -> Tests (RED) -> Implement (GREEN) -> Verify -> Commit -> Vercel Preview

---

## File-Touch Plan

### Database & Backend (`src/lib/*`, `src/app/api/*`)
1. `src/lib/security/rate-limit.ts`
   - Upgrade to sliding-window rate limiter supporting optional Upstash Redis REST (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`) with bounded in-memory sliding-window fallback (`Retry-After` headers).
2. `src/lib/db/queries.ts`
   - Add Supabase CRUD & mock-mode stores for:
     - `studio_jobs` (`createStudioJob`, `getStudioJobById`, `listStudioJobs`, `updateStudioJob`).
     - `prompt_presets` (`listPromptPresets`, `upsertPromptPreset`, `deletePromptPreset`).
     - `threads` soft delete / restore / share token (`softDeleteUserThread`, `restoreUserThread`, `setThreadShareSettings`, `getSharedThreadSnapshotByToken`).
     - Server-aggregated usage analytics (`getUserUsageAnalytics`) from `routing_logs` + `messages`.
3. `src/lib/ai/kling.ts`
   - Persist job state cleanly, distinguish live Kling JWT generation vs explicit `demoPreviewMode` (no silent mock replacement when keys are absent).
4. `src/lib/ai/router.ts` & `src/app/api/chat/route.ts` & `src/app/api/compare/route.ts`
   - Gate fallback sample responses behind explicit `demoPreviewMode` when user has zero API keys (unless running `SUPABASE_MOCK_MODE=true` unit tests), returning actionable `MISSING_API_KEY` error metadata otherwise.
   - Enforce sliding-window `checkRateLimitAsync` with `Retry-After` on `/api/chat` and `/api/compare`.
5. `src/app/api/studio/jobs/route.ts` & `src/app/api/studio/jobs/[id]/route.ts` & `src/app/api/media/route.ts`
   - Real async Supabase `studio_jobs` job queue (`queued` -> `running` -> `done` | `failed` | `cancelled`), polling/progress, Cancel, Retry, rate-limiting, and `demoPreviewMode` gating.
6. `src/app/api/keys/route.ts` & `src/app/api/providers/test/route.ts`
   - Enforce `checkRateLimitAsync` + key masking verification + Test Key latency/status normalization (`Valid · 190ms`, `Invalid`, `Rate-Limited`).
7. `src/app/api/presets/route.ts`
   - New REST endpoint (`GET`, `POST`, `PATCH`, `DELETE`) backed by Supabase `prompt_presets`.
8. `src/app/api/threads/route.ts` & `src/app/api/threads/share/route.ts`
   - Soft delete (`deleted_at`), restore (`restore: true`), permanent delete (`permanent=true`), and `POST`/`DELETE` thread share token endpoints (`share_token`, `share_include_attachments`).
9. `src/app/api/usage/route.ts`
   - Server-aggregated usage analytics (`routing_logs` + `messages`) for daily/monthly spend, input/output/cached tokens, top models, and Auto-Route savings.
10. `src/app/api/upload/route.ts`
    - Ensure `checkRateLimitAsync` compatibility.

### State Store (`src/stores/useWorkspaceStore.ts`)
11. `src/stores/useWorkspaceStore.ts`
    - Add `demoPreviewMode` + `setDemoPreviewMode`, `leftRailWidth` + `setLeftRailWidth`, `dailyBudgetCapUsd`, `workspaceBudgetCaps`, `reducedMotionOverride`, Canvas named checkpoints (`createArtifactCheckpoint`), Studio `studio_jobs` sync/retry/cancel, soft-delete sync (`restoreTrashedThread`), and `prompt_presets` DB sync.

### Frontend Components & Routes (`src/components/*`, `src/app/*`)
12. `src/components/shell/LivingCanvas.tsx`, `src/components/canvas/CanvasPreview.tsx`, `src/components/canvas/CanvasEditor.tsx`, `src/components/canvas/VersionSlider.tsx`, `src/components/canvas/ExportMenu.tsx`, `src/lib/security/sanitize.ts`
    - 100% height iframe preview container + React/JSX/SVG/Chart preview support + multi-file bundling.
    - Console drawer 1-click **"Ask AI to fix error"** button.
    - Named checkpoints in `VersionSlider`.
    - Sandboxed CSP isolation notice in Canvas footer.
    - `<1024px` full-screen slide-up bottom sheet (`side="bottom"`).
    - Handle `?sharedArtifact=` load cleanly in `WorkspaceShell.tsx`.
13. `src/app/(workspace)/studio/page.tsx`, `src/components/studio/MediaGeneratorForm.tsx`, `src/components/studio/MediaGallery.tsx`
    - Studio mode header (`Text to Image`, `Image to Video`, `Image to Image`) without chat model picker.
    - Wire `/api/studio/jobs` async queue with ETA, progress bar, Cancel, Retry, Demo Preview Mode banner when zero keys configured.
    - Add interactive Asset Detail Inspector modal in `MediaGallery.tsx` (`prompt`, `settings`, `cost`, `Reuse Settings`, `Send to Chat`, `Send to Canvas`, `Download`).
14. `src/components/shell/LeftRail.tsx`, `src/components/shell/CommandPalette.tsx`, `src/components/chat/MessageCard.tsx`
    - 150ms debounced `⌘F` thread/message search + resizable left rail width (drag handle) + Undo toast on Trash delete + 1-click **"Save message as preset"** button on `MessageCard.tsx`.
15. `src/app/(workspace)/settings/page.tsx`, `src/components/settings/UsageDashboardTab.tsx`, `src/components/settings/PromptPresetsManager.tsx`
    - Consolidate `Data` & `Privacy` into the clean **7 tabs** (`General`, `Models`, `Keys`, `Usage`, `Appearance`, `Data & Privacy`, `Shortcuts`).
    - Explicit **"Test Key"** button + inline AES-256-GCM note beside each provider input.
    - Server-backed `UsageDashboardTab` with daily/monthly/per-workspace budget caps & alerts + CSV export.
    - Optional **"Demo Preview Mode"** toggle & accessible **"Reduced Motion"** toggle.
16. `src/components/shell/TopBar.tsx`, `src/components/shell/WorkspaceShell.tsx`, `src/components/shell/MobileBottomNav.tsx`, `src/components/shell/FeatureTour.tsx`, `src/components/shell/ConnectivityBanner.tsx`, `src/app/share/page.tsx`, `src/app/globals.css`
    - Rename `"Compress Context Ledger"` -> **"Summarize earlier messages"** with exact estimated tokens freed (`TopBar.tsx`, `UnifiedComposer.tsx`).
    - Thread Share Link popover/toggle (`share_token`, include-attachments toggle) & server-backed `/share?token=...` rendering.
    - Demo Preview Mode indicator pill when zero keys configured + active.
    - Skip-to-main-content link (`#main-content`), `<1024px` responsive ergonomics (`>=44px` touch targets), `contain` GPU optimization, and WCAG AA focus/contrast polish.

### Docs, E2E & Verification (Phase 7)
17. `docs/looma-api.postman_collection.json`
    - Complete Postman v2.1 API collection covering all Looma endpoints.
18. `playwright.config.ts` & `e2e/looma.spec.ts`
    - Playwright + `@axe-core/playwright` end-to-end flows, keyboard nav, WCAG 2.1 AA audit, and responsive viewport tests (`1440px`, `1024px`, `390px`).
19. Unit & integration tests (`src/**/*.test.ts(x)`)
    - TDD test coverage for sliding-window rate limiter, `studio_jobs` API/DB, `presets` API, `threads` soft-delete/share, `usage` API, `demoPreviewMode` gating, `LivingCanvas` console fix / checkpoints / `<1024px` sheet, and `UsageDashboardTab`.
