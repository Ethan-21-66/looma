# Looma Slice 1 Design Document

**Date:** 2026-11-30  
**Target Directory:** `/Users/saksham/Switchyard/looma/`  
**Scope:** Slice 1 — Foundation, Auth, Database & 3-Pane UI Shell

## 1. Intent & Goals
Looma is a Multi-Model & Multimodal AI Workspace. Slice 1 establishes the production-grade foundation:
- Strict TypeScript Next.js 16 App Router application with Tailwind CSS v4, shadcn/ui, Lucide icons, and Zustand v5.
- Clerk authentication (`@clerk/nextjs`) using Next.js 16 `src/proxy.ts`, `<Suspense>` boundaries for Cache Components, and `/api/webhooks/clerk` verified via `verifyWebhook(req)` (`CLERK_WEBHOOK_SIGNING_SECRET`).
- Supabase schema (`supabase/migrations/0001_initial_schema.sql`) using Clerk `TEXT` user IDs, RLS policies, `pgvector` similarity RPC, and `workspace-uploads` storage bucket, plus server/client/admin Supabase clients using Clerk's `accessToken: () => auth().getToken()` integration and a clean local/mocked fallback mode when `.env.local` has no live Supabase project yet.
- 3-Pane Adaptive Workspace Shell (`WorkspaceShell`, `LeftRail`, `TopBar`, `UnifiedComposer` with skeleton state, and `LivingCanvas` drawer) supporting Light and Deep Charcoal Dark (`#0E1015` / `#171A21`) themes.
- `/api/health` endpoint reporting application and database connectivity.

### Non-Goals (Deferred to Later Slices)
- Live LLM streaming (`/api/chat`, `/api/compare`, `/api/handoff`), Tavily web search, Kling AI studio generation, file RAG ingestion, and interactive Canvas code/diagram sandboxing.

## 2. Approaches Considered & Selected

| Approach | Trade-offs | Decision |
| --- | --- | --- |
| **Option A: Next.js 16 + `@clerk/nextjs` (Latest)** | Uses `src/proxy.ts` instead of `src/middleware.ts`, `<Suspense>` around request-reading auth components (`auth()`, `<Show>`, `<SignIn />`, `<SignUp />`), `CLERK_WEBHOOK_SIGNING_SECRET`, and `accessToken` callback for Supabase. Aligned with current Context7 docs. | **Selected** |
| **Option B: Next.js 15 + `@clerk/nextjs`** | Preserves `src/middleware.ts` path verbatim without Cache Components `<Suspense>` constraints, but pins an older major Next.js release. | Rejected |

## 3. Architecture & Decisions
1. **Auth & Cache Components:** `src/proxy.ts` exports bare `clerkMiddleware()` with Clerk's recommended static + `/(api|trpc)(.*)` + `/__clerk/(.*)` matcher. Auth pages (`/sign-in/[[...sign-in]]`, `/sign-up/[[...sign-up]]`) and header/topbar `<Show>` controls wrap Clerk request-reading components in `<Suspense>`.
2. **Webhook Sync:** `src/app/api/webhooks/clerk/route.ts` verifies Svix signatures via `verifyWebhook(req)`, upserts `public.profiles` on `user.created` / `user.updated`, creates a default `"General"` workspace on `user.created` (idempotently), and deletes profiles on `user.deleted`.
3. **Database & Local Fallback:** `src/lib/db/env.ts` detects whether live Supabase credentials are configured (`NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY`, plus `SUPABASE_SERVICE_ROLE_KEY` on server). When `SUPABASE_MOCK_MODE=true` or URL/keys are unset/placeholder, DB helpers and `/api/health` use a deterministic in-memory fallback (`database: 'mocked'`, HTTP 200) so the app boots with zero failed network requests.
4. **3-Pane Adaptive Shell & Themes:** CSS variables in `src/app/globals.css` define Light mode and Deep Charcoal Dark mode (`--bg-canvas: #0E1015`, `--bg-surface: #171A21`). `useWorkspaceStore` (`src/stores/useWorkspaceStore.ts`) persists active model, mode (`chat` | `compare` | `studio`), rail collapsed state, canvas open state, and draft input per thread using Zustand `persist` with `skipHydration` or safe client hydration.
5. **Verification Gate:** `npx tsc --noEmit` (0 errors), Vitest unit tests (store, AI registry, health route, webhook route, shell components), and live inspection via the built-in browser subagent confirming 0 console errors and 0 failed network requests.
