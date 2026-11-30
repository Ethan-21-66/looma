# Looma Slice 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scaffold and verify Looma Slice 1 (Next.js 16 + Clerk + Supabase schema/clients + 3-Pane Adaptive UI Shell + `/api/health` + Vitest tests) at `/Users/saksham/Switchyard/looma/`.

**Architecture:** Next.js 16 App Router with `src/proxy.ts` for Clerk middleware, `<Suspense>` boundaries around auth-reading components for Cache Components compatibility, Clerk-to-Supabase `accessToken` integration with a clean local/mocked fallback for boot-time resilience, and a Zustand-backed 3-pane adaptive workspace shell in Light and Deep Charcoal Dark (`#0E1015` / `#171A21`) themes.

**Tech Stack:** Next.js 16, React 19, TypeScript (`strict: true`), Tailwind CSS v4, shadcn/ui, Lucide React, Zustand v5, `@clerk/nextjs`, `@supabase/supabase-js`, `next-themes`, `sonner`, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-30-looma-slice-1-design.md`

## Global Constraints
- `tsconfig.json` must keep `"strict": true`.
- Next.js 16 conventions: `src/proxy.ts` (not `src/middleware.ts`), `<Suspense>` around `auth()`, `<Show>`, `<SignIn />`, `<SignUp />`.
- Clerk webhook uses `verifyWebhook(req)` from `@clerk/nextjs/webhooks` and `CLERK_WEBHOOK_SIGNING_SECRET`.
- Supabase server/client clients inject Clerk session token via `accessToken`.
- Dark mode surface colors: `#0E1015` (canvas) and `#171A21` (elevated surface).
- Every task passes `npx tsc --noEmit` and relevant Vitest tests.

## Review Focus
- Clerk Cache Components prerender failures when `auth()`, `<Show>`, `<SignIn />`, or `<SignUp />` lack `<Suspense>` boundaries.
- Missing or placeholder Supabase env vars crashing `/api/health` or server renders on fresh boot.
- Zustand `persist` SSR hydration mismatch in Next.js App Router client components.
- Duplicate `"General"` workspace creation if Clerk retries `user.created` webhook delivery.
- Webhook route accidentally blocked by auth checks (must remain public, verified only by `verifyWebhook(req)`).

---

### Task 1: Project Scaffold, Dependencies, Env & Vitest Setup

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `.env.example`, `.env.local`, `vitest.config.ts`, `vitest.setup.ts`, `public/logo.svg`, `public/icons/*.svg`

- [ ] **Step 1:** Run `create-next-app` in `/Users/saksham/Switchyard/looma` (`--ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm --yes`), ensuring `/opt/homebrew/bin` is on `PATH`.
- [ ] **Step 2:** Install core dependencies (`@clerk/nextjs`, `@supabase/supabase-js`, `zustand`, `lucide-react`, `next-themes`, `sonner`, `clsx`, `tailwind-merge`, `class-variance-authority`) and dev dependencies (`vitest`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `vite-tsconfig-paths`).
- [ ] **Step 3:** Initialize shadcn/ui (`npx shadcn@latest init -y -d`) and add base UI components (`button`, `badge`, `dialog`, `dropdown-menu`, `input`, `scroll-area`, `separator`, `sheet`, `skeleton`, `textarea`, `tooltip`).
- [ ] **Step 4:** Provision temporary accountless Clerk dev keys via `npx -y clerk@latest init --no-skills` (or extract/configure `.env.local` safely without breaking existing config) and write `.env.example` + `.env.local` (with `SUPABASE_MOCK_MODE=true` fallback).
- [ ] **Step 5:** Create `public/logo.svg` and provider SVG badges under `public/icons/` (`gemini.svg`, `openai.svg`, `anthropic.svg`, `openrouter.svg`, `kling.svg`).
- [ ] **Step 6:** Configure `vitest.config.ts` and `vitest.setup.ts` and verify `npx vitest run` executes cleanly.

### Task 2: Database Migration, Types & AI Registry

**Files:**
- Create: `supabase/migrations/0001_initial_schema.sql`
- Create: `src/types/database.ts`, `src/types/ai.ts`
- Create: `src/lib/ai/registry.ts`
- Test: `src/lib/ai/__tests__/registry.test.ts`

- [ ] **Step 1:** Write failing Vitest tests in `src/lib/ai/__tests__/registry.test.ts` asserting model catalog entries, default model `'gemini-2.5-pro'`, fallback chains, and helper lookup `getModelById`.
- [ ] **Step 2:** Run `npx vitest run src/lib/ai/__tests__/registry.test.ts` and verify it fails.
- [ ] **Step 3:** Create `supabase/migrations/0001_initial_schema.sql` with the exact approved schema, RLS policies, triggers, `match_document_chunks` RPC, and `workspace-uploads` storage bucket.
- [ ] **Step 4:** Implement `src/types/database.ts`, `src/types/ai.ts`, and `src/lib/ai/registry.ts`.
- [ ] **Step 5:** Run Vitest test and verify PASS.

### Task 3: Supabase Clients, Health Route & Clerk Webhook

**Files:**
- Create: `src/lib/db/env.ts`, `src/lib/db/supabase-server.ts`, `src/lib/db/supabase-client.ts`, `src/lib/db/supabase-admin.ts`, `src/lib/db/queries.ts`
- Create: `src/app/api/health/route.ts`
- Create: `src/app/api/webhooks/clerk/route.ts`
- Test: `src/app/api/health/__tests__/route.test.ts`, `src/app/api/webhooks/clerk/__tests__/route.test.ts`

- [ ] **Step 1:** Write failing Vitest tests for `/api/health` (mock fallback mode + live mode error handling) and `/api/webhooks/clerk` (`400` on invalid signature, `200` on `user.created` upserting profile + creating idempotent `"General"` workspace, `user.updated`, `user.deleted`).
- [ ] **Step 2:** Run Vitest and verify tests fail.
- [ ] **Step 3:** Implement `src/lib/db/*`, `src/app/api/health/route.ts`, and `src/app/api/webhooks/clerk/route.ts` using Clerk `accessToken` integration and `verifyWebhook(req)`.
- [ ] **Step 4:** Run Vitest tests and verify PASS.

### Task 4: Clerk Proxy, Auth Pages & Root Layout / Theme

**Files:**
- Create: `src/proxy.ts`
- Create: `src/components/theme-provider.tsx`
- Create: `src/app/(auth)/sign-in/[[...sign-in]]/page.tsx`
- Create: `src/app/(auth)/sign-up/[[...sign-up]]/page.tsx`
- Modify: `src/app/layout.tsx`, `src/app/globals.css`

- [ ] **Step 1:** Create `src/proxy.ts` with bare `clerkMiddleware()` and recommended matcher.
- [ ] **Step 2:** Configure `src/app/globals.css` with Light and Deep Charcoal Dark (`#0E1015` / `#171A21`) CSS design tokens.
- [ ] **Step 3:** Create `src/components/theme-provider.tsx`, update `src/app/layout.tsx` (`ClerkProvider`, `ThemeProvider`, `Toaster`), and add `(auth)` sign-in / sign-up pages wrapped in `<Suspense>`.

### Task 5: Zustand Store & 3-Pane Adaptive Workspace Shell

**Files:**
- Create: `src/stores/useWorkspaceStore.ts`
- Create: `src/components/shell/WorkspaceShell.tsx`, `src/components/shell/LeftRail.tsx`, `src/components/shell/TopBar.tsx`, `src/components/shell/LivingCanvas.tsx`, `src/components/shell/OnboardingModal.tsx`
- Create: `src/components/chat/UnifiedComposer.tsx`
- Create: `src/app/(workspace)/layout.tsx`, `src/app/(workspace)/page.tsx`, `src/app/(workspace)/c/[threadId]/page.tsx`, `src/app/(workspace)/studio/page.tsx`, `src/app/(workspace)/settings/page.tsx`
- Test: `src/stores/__tests__/useWorkspaceStore.test.ts`, `src/components/shell/__tests__/WorkspaceShell.test.tsx`

- [ ] **Step 1:** Write failing Vitest tests for `useWorkspaceStore` (model switching, mode switching, rail/canvas toggles, draft persistence) and `WorkspaceShell` (renders LeftRail, TopBar, UnifiedComposer, toggles LivingCanvas).
- [ ] **Step 2:** Run Vitest and verify tests fail.
- [ ] **Step 3:** Implement `useWorkspaceStore.ts`, `LeftRail.tsx`, `TopBar.tsx`, `UnifiedComposer.tsx` (with `UnifiedComposerSkeleton`), `LivingCanvas.tsx`, `WorkspaceShell.tsx`, and the `(workspace)` routes.
- [ ] **Step 4:** Run Vitest tests and verify PASS.

### Task 6: Verification Gate (Typecheck, Tests, Build & Browser Inspection)

- [ ] **Step 1:** Run `npx tsc --noEmit` and confirm 0 errors.
- [ ] **Step 2:** Run `npx vitest run` and confirm all unit tests pass.
- [ ] **Step 3:** Run `npm run build` and confirm clean production build (including Cache Components prerendering).
- [ ] **Step 4:** Start the dev/prod server and inspect the live app via the built-in `browser` subagent across Light and Dark modes, testing rail/canvas toggles, model picker, mode switcher, and `/api/health` — confirming 0 console errors and 0 failed network requests.
