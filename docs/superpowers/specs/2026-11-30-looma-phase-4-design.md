# Looma Phase 4 Design Document

**Date:** 2026-11-30  
**Target Directory:** `/Users/saksham/Switchyard/looma/`  
**Scope:** Phase 4 — Production Hardening, Sentry Monitoring, Security Headers & Deployment

## 1. Intent & Goals
Harden Looma for production release:
1. **Production Error Monitoring (`@sentry/nextjs`):**
   - Instrument client (`src/instrumentation-client.ts`), server/edge (`src/instrumentation.ts`, `src/sentry.server.config.ts`, `src/sentry.edge.config.ts`), and root error boundary (`src/app/global-error.tsx`).
   - Scrub sensitive headers (`authorization`, `cookie`, `x-api-key`, `svix-*`), Clerk session tokens, and decrypted BYOK API keys via a shared `scrubSentryEvent()` `beforeSend` hook (`src/lib/security/sentry-scrub.ts`).
   - Treat placeholder Sentry DSNs (`https://...@sentry.io/...`) as disabled so local/CI runs emit zero failed ingest requests.
2. **Security Headers & Health Observability (`next.config.ts`, `/api/health`):**
   - Apply `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and a Clerk/Supabase/Sentry/Canvas-compatible `Content-Security-Policy` via `async headers()` in `next.config.ts`.
   - Extend `/api/health` to report database connectivity, Clerk auth readiness, and boolean provider/Sentry readiness without exposing any secrets.
3. **Audit, Git Commit & Deployment Readiness:**
   - Initialize Git repository cleanly (ensuring `.env.local` and secrets are gitignored), commit finalized source, verify full `tsc`, Vitest, `eslint`, and `next build`, and deploy to Vercel if authenticated.
