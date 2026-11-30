# Looma Phase 4 Implementation Plan

**Goal:** Integrate `@sentry/nextjs` with `beforeSend` scrubbing, add strict HTTP security headers in `next.config.ts`, expand `/api/health` diagnostics, run full build/test/browser verification, commit to Git, and deploy to Vercel.

**Spec:** `docs/superpowers/specs/2026-11-30-looma-phase-4-design.md`

---

### Task 1: Sentry SDK & PII/Secret Scrubbing
- Install `@sentry/nextjs`.
- Create `src/lib/security/sentry-scrub.ts` + Vitest tests (`src/lib/security/__tests__/sentry-scrub.test.ts`).
- Create `src/instrumentation-client.ts`, `src/instrumentation.ts`, `src/sentry.server.config.ts`, `src/sentry.edge.config.ts`, and `src/app/global-error.tsx`.

### Task 2: Security Headers & Enhanced `/api/health`
- Update `next.config.ts` with `headers()` (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`) and `withSentryConfig`.
- Update `src/app/api/health/route.ts` and `src/app/api/health/__tests__/route.test.ts` to report database, Clerk auth config, and AI provider/Sentry boolean readiness with zero secret leakage.

### Task 3: Full Verification Gate
- Run `npx tsc --noEmit`, `npx vitest run`, `npm run lint`, and `npm run build`.
- Start `npm run start -- -p 3000`, verify security headers and `/api/health` live, and run the browser subagent walkthrough across `/`, `/sign-in`, `/c/[id]`, `/studio`, `/settings`.

### Task 4: Git Commit & Vercel Deployment
- Initialize Git in `/Users/saksham/Switchyard/looma`, verify `.gitignore` excludes `.env.local`, and create a clean commit.
- Check Vercel CLI authentication and deploy/verify live `/api/health` if authenticated (or report exact auth block cleanly).
