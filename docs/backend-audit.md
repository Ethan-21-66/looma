# Looma Backend & Architecture Audit (Phase 0 Baseline)

- **Audit Date:** 2026-12-05
- **Repository:** `/Users/saksham/Switchyard/looma`
- **Active Branch:** `feat/phase-5-7-canvas-studio-a11y-release` (HEAD `5cc3575`)
- **Environment Mode Observed:** `SUPABASE_MOCK_MODE=true`, `NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co`, and zero server AI provider keys configured in `.env.local` or shell.

---

## 1. Architecture & Next.js 16 Inventory

### 1.1 API Route Handlers (`src/app/api/**/route.ts`) — 20 Routes
| Route | Methods | Auth (`auth()`) | Rate Limit | `runtime`/`dynamic`/`maxDuration` | `after()` | Notes |
|---|---|---|---|---|---|---|
| `/api/health` | `GET` | Public | None | Default | No | Returns `{ ok, status, database, mode, message, timestamp, auth, providers }`; missing `version` & `latencyMs` fields. |
| `/api/chat` | `POST` | Clerk + mock fallback | `userId:chat` (30/min) | **Missing** | **No** | SSE stream; byte-0 `meta` hardcodes `keySource: 'mock'`; lacks `clientMessageId` idempotency, per-thread turn lock, concurrent stream cap, and SSE heartbeat comments. |
| `/api/compare` | `POST` | Clerk + mock fallback | `userId:compare` (30/min) | **Missing** | **No** | Handles `judge`, `synthesize`, and parallel SSE compare. `judge` returns fabricated `5.0-9.8` rubric scores when offline/keyless. |
| `/api/compare/eval` | `GET`, `POST` | Clerk + mock fallback | None | Default | No | Persists `arena_evals` + calls `recordModelCallTrace`. |
| `/api/enhance` | `POST` | Clerk + mock fallback | None | Default | No | Uses `enhancePromptWithOrchestrator`, which returns deterministic stub text (`Objective: ...`) on failure instead of returning original + structured error. |
| `/api/handoff` | `POST` | Clerk + mock fallback | None | Default | No | Compresses history via `generateHandoffLedger` and updates `threads.handoff_summary`. |
| `/api/title` | `POST` | Clerk + mock fallback | None | Default | No | Generates thread title; currently invoked separately instead of inside `/api/chat` `after()`. |
| `/api/models` | `GET`, `POST`, `DELETE` | Clerk + mock fallback | None | Default | No | Manages `custom_providers` & `custom_models`; uses `validateProviderBaseUrl`. |
| `/api/models/live` | `GET` | Clerk + mock fallback | None | Default | No | Probes `/v1beta/models`, `/v1/models`, `/v1/models`. Uses outdated `anthropic-version: 2023-06-01`, no 5m SWR cache, and returns static `MODEL_CATALOG` pretending to be live models when keyless (`route.ts:218`). |
| `/api/providers/test` | `POST` | Clerk + mock fallback | `userId:provider-test` (20/min) | Default | No | Tests provider credentials; `kling` check only validates string presence (`router.ts:1088-1107`). |
| `/api/keys` | `GET`, `POST`, `DELETE` | Clerk + mock fallback | `userId:keys` (30/min) | Default | No | Encrypts BYOK keys via AES-256-GCM; caches without `(key_version, updated_at)`. |
| `/api/upload` | `POST` | Clerk + mock fallback | `userId:upload` (20/min) | Default | No | Magic-byte check + optional VirusTotal + Supabase Storage + `unpdf` (no page cap) + embeddings. |
| `/api/search` | `POST` | Clerk + mock fallback | None | Default | No | Proxies Tavily; returns fake `buildMockCitations` on failure or missing key. |
| `/api/studio/jobs` | `GET`, `POST` | Clerk + mock fallback | `userId:studio` (20/min) | Default | No | Creates `studio_jobs` row + starts Kling/mock task; lacks idempotency key & user quota cap. |
| `/api/studio/jobs/[id]` | `GET`, `PATCH`, `DELETE` | Clerk + mock fallback | `userId:studio` (25/min) | Default | No | Polls/cancels/retries; does not propagate cancel to Kling API or mirror expiring Kling URLs to Storage. |
| `/api/media` | `POST`, `GET`, `DELETE` | Clerk + mock fallback | `userId:studio` (20/min) | Default | No | Legacy media route alongside `/api/studio/jobs`. |
| `/api/threads` | `GET`, `PATCH`, `DELETE` | Clerk + mock fallback | None | Default | No | Lists/updates/soft-deletes/restores/deletes threads. `PATCH` does not accept `systemPrompt` or `pinnedContext`. |
| `/api/threads/share` | `GET`, `POST` | `GET` public, `POST` auth | None | Default | No | Manages `share_token` on `threads`. |
| `/api/messages` | `GET`, `PATCH`, `DELETE` | Clerk + mock fallback | None | Default | No | Fetches/updates feedback & branch index/deletes messages. |
| `/api/profile` | `GET`, `PATCH` | Clerk + mock fallback | None | Default | No | Reads/updates only `default_model` & `orchestrator_model`. |
| `/api/workspaces` | `GET`, `POST`, `PATCH`, `DELETE` | Clerk + mock fallback | None | Default | No | CRUD on `workspaces`. |
| `/api/presets` | `GET`, `POST`, `PATCH`, `DELETE` | Clerk + mock fallback | None | Default | No | CRUD on `prompt_presets`. |
| `/api/usage` | `GET` | Clerk + mock fallback | None | Default | No | Aggregates `messages` (up to 500) + `routing_logs` (up to 500). |
| `/api/routing-logs` | `GET` | Clerk + mock fallback | None | Default | No | Lists up to 60 `routing_logs` rows. |
| `/api/export/google-docs` | `POST` | Clerk + mock fallback | None | Default | No | Calls `docs.googleapis.com` if `GOOGLE_DOCS_ACCESS_TOKEN` set; otherwise returns `docs.new?title=...` link. |
| `/api/webhooks/clerk` | `POST` | Svix (`verifyWebhook`) | None | Default | No | Verifies Clerk webhook & syncs `profiles` + default workspace. |

### 1.2 Next.js 16 Configuration, Proxy, Telemetry & Client Persistence
- **Proxy (`src/proxy.ts`):** Uses `clerkMiddleware()` from `@clerk/nextjs/server` with matcher excluding `_next` & static extensions, covering `/`, `/(api|trpc)(.*)`, and `/__clerk/(.*)`. No `x-request-id` injection or Origin/Referer guard on mutating API routes.
- **Next Config (`next.config.ts`):** Enables `cacheComponents: true`, `partialPrefetching: true`, `experimental.optimizePackageImports: ['lucide-react', '@radix-ui/react-icons']`, Turbopack CSS rule, `withSentryConfig`, and security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy` including `'unsafe-inline' 'unsafe-eval'` in `script-src`).
- **AI Layer (`src/lib/ai/`):**
  - `registry.ts`: 17 catalog entries (`auto` + 16 models across Gemini 4/3.8/3.5, OpenAI GPT-6.x, Anthropic Claude 5.5, OpenRouter, Kling v1.6) + `normalizeModelId()` + `estimateCostUsd()` (flat per-1M pricing, no tiered thresholds, returns `0` instead of `null` when unknown).
  - `router.ts`: Monolithic router mixing key resolution, `@ai-sdk/*` (`anthropic`, `openai`, `openai-compatible`), `@google/genai`, `createMockStream` (`setTimeout(10)`), `primeFirstChunk`, fallback loop, and `testProviderConnection`. No unified adapter folder (`src/lib/ai/adapters/` missing).
  - `orchestrator.ts`: Runs `classifyPromptWithOrchestrator` with **260ms** `AbortSignal.timeout(260)` (not 2.5s), zero retries, and swallows failures into deterministic heuristics without tagging `source: "heuristic"` in `routing_logs`.
  - `kling.ts`: Uses `HS256` JWT; `pollKlingTaskStatus` hardcodes `videos/text2video/${taskId}` even for `image2video` jobs (`kling.ts:408`), and falls back to SVG mock generation unless `demoPreviewMode === false`.
- **Telemetry & Instrumentation:**
  - `src/instrumentation.ts`, `src/sentry.server.config.ts`, `src/sentry.edge.config.ts`, `src/instrumentation-client.ts` wire `@sentry/nextjs` with `scrubSentryEvent`.
  - `src/lib/telemetry/tracer.ts` uses `queueMicrotask(...)` instead of Next.js `after()` (`next/server`), risking dropped telemetry/DB writes on serverless shutdown.
- **Client Persistence (`src/stores/useWorkspaceStore.ts`):**
  - Persists to `localStorage` under key `looma-workspace-store` using `createJSONStorage(() => localStorage)` with **no `version`**, **no `migrate`**, and **no `try/catch` wrapper** for `QuotaExceededError` / Safari Private Mode.
- **`process.env.*` References:**
  - Defined in `.env.local`: `BYOK_ENCRYPTION_SECRET`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL`, `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL`, `NEXT_PUBLIC_SUPABASE_URL` (placeholder), `NEXT_PUBLIC_SUPABASE_ANON_KEY` (placeholder), `SUPABASE_SERVICE_ROLE_KEY` (placeholder), `SUPABASE_MOCK_MODE=true`, `VERCEL_OIDC_TOKEN`.
  - Referenced in code (`src/` & `next.config.ts`) without centralized Zod `src/lib/env.ts`: `GEMINI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `KLING_ACCESS_KEY`, `KLING_SECRET_KEY`, `TAVILY_API_KEY`, `GOOGLE_DOCS_ACCESS_TOKEN`, `VIRUSTOTAL_API_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `ARIZE_API_KEY`, `ARIZE_SPACE_ID`, `ARIZE_OTLP_ENDPOINT`, `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

---

## 2. Live Model Truth Table (`scripts/smoke-live.ts`)

Executed `node scripts/smoke-live.ts` on 2026-12-05 (0 server provider keys present in `.env.local` or shell):

| model_id | provider | key_source | live_discovery | streaming_ok | usage_returned | ttft_ms | grade |
|---|---|---|---|---|---|---|---|
| `gemini-4-hydrogen` | gemini | none (`GEMINI_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `gemini-4-neon` | gemini | none (`GEMINI_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `gemini-4-carbon` | gemini | none (`GEMINI_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `gemini-3.8-flash` | gemini | none (`GEMINI_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `gemini-3.5-flash-lite` | gemini | none (`GEMINI_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `gpt-6.2-sol` | openai | none (`OPENAI_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `gpt-6.2-astra` | openai | none (`OPENAI_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `gpt-6.1-terra` | openai | none (`OPENAI_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `gpt-6-luna` | openai | none (`OPENAI_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `claude-sonnet-5-5` | anthropic | none (`ANTHROPIC_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `claude-opus-5-5` | anthropic | none (`ANTHROPIC_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `claude-haiku-5-5` | anthropic | none (`ANTHROPIC_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `deepseek/deepseek-r1` | openrouter | none (`OPENROUTER_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `meta-llama/llama-3.3-70b-instruct` | openrouter | none (`OPENROUTER_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `mistralai/mistral-large` | openrouter | none (`OPENROUTER_API_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |
| `kling-v1.6` | kling | none (`KLING_ACCESS_KEY`, `KLING_SECRET_KEY`) | skipped | skipped | skipped | n/a | ⚪ NEEDS KEY |

---

## 3. Schema, RLS & Query Audit (`supabase/migrations/0001` – `0007` & `src/lib/db/queries.ts`)

| Table | RLS Enabled | Policy Check | FK / Cascade | Indexes | Gaps / Defects |
|---|---|---|---|---|---|
| `profiles` | Yes (`0001:196`) | `id = requesting_user_id()` (`0001:206`, no `TO authenticated`) | Root PK | PK only | Missing `privacy_mode`, `routing_policy`, `budget_cap_usd`, `daily_budget_cap_usd`, appearance prefs. |
| `user_api_keys` | Yes (`0001:197`) | `user_id = requesting_user_id()` (`0001:209`, no `TO authenticated`) | `ON DELETE CASCADE` | `UNIQUE(user_id, provider)` | Missing `key_version` column for rotation & cross-instance cache key `(userId, provider, key_version, updated_at)`. |
| `workspaces` | Yes (`0001:198`) | `user_id = requesting_user_id()` (`0001:212`) | `ON DELETE CASCADE` | `idx_workspaces_user_id` | Default `color` is `'#6366F1'` (purple/indigo — violates Looma Obsidian/Warm Paper accent invariant!). |
| `threads` | Yes (`0001:199`) | `user_id = requesting_user_id()` (`0001:215`) | `workspace_id ON DELETE SET NULL`, `user_id CASCADE` | `idx_threads_user_updated`, `idx_threads_user_workspace_updated`, `idx_threads_deleted_at`, `idx_threads_share_token` | Existing `compare_models` array rows never migrated from `'claude-sonnet-4'` to `'claude-sonnet-5-5'`. |
| `messages` | Yes (`0001:200`) | `user_id = requesting_user_id()` (`0001:218`) | `thread_id CASCADE`, `user_id CASCADE`, `parent_message_id SET NULL` | `idx_messages_thread_created`, `idx_messages_parent_branch`, `idx_messages_thread_status` | Missing `(user_id, created_at DESC)` index (used by `getUserUsageAnalytics`!) and missing `client_message_id` unique constraint for double-submit idempotency. |
| `artifacts` & `artifact_versions` | Yes (`0001:201-202`) | `user_id = requesting_user_id()` (`0001:221-224`) | `thread_id CASCADE`, `artifact_id CASCADE` | `idx_artifacts_thread`, `idx_artifact_versions_artifact` | **100% unused by runtime code**; Canvas writes only to `localStorage`. |
| `document_chunks` | Yes (`0001:203`) | `user_id = requesting_user_id()` (`0001:227`) | `thread_id CASCADE`, `user_id CASCADE` | `idx_document_chunks_thread`, HNSW `embedding` | **`match_document_chunks` RPC (`0001:257`) filters `dc.user_id = public.requesting_user_id()`, which evaluates to `NULL` when called by `createAdminSupabaseClient()` (`queries.ts:969`), silently returning 0 RAG hits in production!** |
| `prompt_presets` | Yes (`0006:143`) | `TO authenticated` + `IS NOT NULL` (`0006:149`) | `user_id CASCADE` | `idx_prompt_presets_user_sort` | `template` column added in `0006:57` duplicates `prompt_template`. |
| `arena_evals` | Yes (`0006:144`) | `TO authenticated` + `IS NOT NULL` | `user_id CASCADE`, `thread_id SET NULL` | `idx_arena_evals_user_created` | None critical. |
| `routing_logs` | Yes (`0006:145`) | `TO authenticated` + `IS NOT NULL` | `user_id CASCADE`, `thread_id SET NULL` | `idx_routing_logs_user_created` | Missing `orchestrator_source` (`llm` vs `heuristic`) and `ttft_ms` / `fallback_used` columns. |
| `studio_jobs` | Yes (`0006:146`) | `TO authenticated` + `IS NOT NULL` | `user_id CASCADE` | `idx_studio_jobs_user_created` | Missing `idempotency_key` and `storage_path` for mirrored outputs. |

- **`select('*')` Scan:** 0 occurrences of `select('*')` in `src/` (clean!).
- **Supabase Advisors:** Cannot run live `get_advisors` (`supabase_mcp:list_projects` returned `[]`, and `.env.local` has placeholder URL + `SUPABASE_MOCK_MODE=true`).
- **Bootstrap & Pooling:** No `get_workspace_bootstrap(p_user_id)` RPC; `createAdminSupabaseClient()` instantiates a fresh client per query without singleton pooling or bounded fetch timeout (`src/lib/db/supabase-admin.ts:5-17`).

---

## 4. Latency Baseline (Phase 0 Local Measurement)

Measured against local Next.js 16.4.6 dev server (`npx next dev -p 3199`, `SUPABASE_MOCK_MODE=true`, mock streams, `n = 5` warm requests after first-compile):

| Metric | Cold / 1st Compile | Warm p50 | Warm p95 | Conditions / Notes |
|---|---|---|---|---|
| Server Cold Start (`next dev` -> `/api/health` 200) | `2591 ms` | — | — | Local macOS Apple Silicon |
| `GET /api/health` | `12 ms` | `5 ms` | `6 ms` | Mocked Supabase (`database: 'mocked'`) |
| `POST /api/chat` (Explicit Model, Byte-0 Meta) | `130 ms` | `7 ms` | `8 ms` | `keySource: 'mock'`, mock stream |
| `POST /api/chat` (Explicit Model, First Delta) | `142 ms` | `18 ms` | `19 ms` | `setTimeout(10)` mock delay |
| `POST /api/chat` (`auto` Route, Byte-0 Meta) | `11 ms` | `8 ms` | `8 ms` | Heuristic router (no API key) |
| `POST /api/chat` (`auto` Route, First Delta) | `22 ms` | `19 ms` | `19 ms` | Heuristic router + mock stream |
| `POST /api/compare` (2 Models, Byte-0 Ping) | `240 ms` | `8 ms` | `13 ms` | `: ping\n\n` frame |
| `POST /api/compare` (2 Models, First Column Delta) | `250 ms` | `20 ms` | `24 ms` | Mock streams |
| Hot DB Query `EXPLAIN ANALYZE` | `⚪ NEEDS LIVE DB` | — | — | Blocked: `SUPABASE_MOCK_MODE=true` & placeholder URL |

**Baseline Test Suite Verification:**
- `npm run typecheck`: `0` errors.
- `npm run lint`: `0` errors.
- `npm test`: `41` test files passed, `147` tests passed (`4.64s`).

---

## 5. Severity-Ranked Findings & Concrete Remediation Plan

### 🔴 CRITICAL

1. **`document_chunks` RAG Search Fails Silently Under Admin Client in Production**
   - **Location:** `supabase/migrations/0001_initial_schema.sql:256-258`, `src/lib/db/queries.ts:969-973`
   - **Cause:** `match_document_chunks` filters `AND dc.user_id = public.requesting_user_id()`, which reads `auth.jwt() ->> 'sub'`. However, `queryMatchingDocumentChunks` calls it via `createAdminSupabaseClient()` (service-role key, where `auth.jwt()` is `NULL`), so the SQL predicate evaluates `dc.user_id = NULL` and returns 0 rows in production.
   - **Fix (Phase 1 / Phase 4):** Add `p_user_id TEXT` parameter to `match_document_chunks` (falling back to `public.requesting_user_id()` when `p_user_id` is omitted, and enforcing `dc.user_id = COALESCE(NULLIF(p_user_id, ''), public.requesting_user_id())` with `SECURITY INVOKER` + caller check), and pass `p_user_id: params.userId` from `queries.ts`.

2. **All Database, Provider, Redis, and Sentry Credentials Missing / Placeholder in `.env.local`**
   - **Location:** `.env.local`, `src/lib/db/env.ts:13-35`
   - **Cause:** `SUPABASE_MOCK_MODE=true`, `NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co`, and zero LLM/search/media/Redis/Sentry keys exist locally, leaving every live feature in mock/fallback mode.
   - **Fix (Phase 1 + User Env):** Add strict Zod boot validation in `src/lib/env.ts` separating client/server vars and surfacing clear operational readiness in `GET /api/health`; request real Supabase/provider keys when ready for live verification.

3. **Zero Fake Behavior Violations: Stubbed Prompt Enhancer, Mock Citations, Fabricated Judge Scores & Auto-Mock Fallback**
   - **Location:**
     - `src/lib/ai/orchestrator.ts:432-494` + `src/components/chat/UnifiedComposer.tsx:708-716` (`buildDeterministicEnhancedPrompt` / `enhancePromptText` generates `"Objective: ... Requirements: ..."` fake enhancement on error).
     - `src/app/api/compare/route.ts:245-271` (fabricates `5.0–9.8` judge scores when keyless/offline).
     - `src/lib/ai/tavily.ts:41-56, 68-75, 97-104` (injects `buildMockCitations` pretending to be search results on missing key or Tavily error).
     - `src/lib/ai/router.ts:587-665, 966-996` (`demoPreviewMode` defaults to `undefined`, so missing keys silently fall into `createMockStream` unless `demoPreviewMode === false` is explicitly passed!).
   - **Fix (Phase 2 & 3):** Make live execution fail honestly with structured error codes (`KEY_MISSING`, `UPSTREAM_5XX`) unless Demo Preview Mode is explicitly enabled (`demoPreviewMode === true`); return original prompt + error on `/api/enhance` failure; return honest error on `/api/compare` judge and `/api/search` when unkeyed/failing.

4. **Non-Blocking Telemetry Uses `queueMicrotask` Instead of Next.js 16 `after()`**
   - **Location:** `src/lib/telemetry/tracer.ts:208-213`, `src/app/api/chat/route.ts:537-551`, `src/app/api/compare/route.ts:548-580`
   - **Cause:** `queueMicrotask` is not guaranteed to survive after a Vercel Serverless Route Handler finishes flushing its response stream.
   - **Fix (Phase 1 & 4):** Wire Next.js 16 `after()` from `next/server` in `/api/chat`, `/api/compare`, and `/api/compare/eval` for Arize AX, `routing_logs` writes, final message/usage persistence, and async thread auto-titling.

5. **SSRF Bypass in Custom Provider URL Guard (No DNS Resolution Check & Allows `http://localhost` in Production)**
   - **Location:** `src/lib/security/url-guard.ts:49-101`
   - **Cause:** Validates only literal URL string hostnames; DNS records resolving to `169.254.169.254`, `127.0.0.1`, or RFC1918 subnets, plus HTTP redirects to restricted hosts, bypass the check. Also allows `http://localhost` even when `NODE_ENV === 'production'`.
   - **Fix (Phase 2):** Perform `dns.lookup` IP validation against all private/loopback/link-local/metadata CIDRs before connecting, block redirects to restricted hosts, disallow `http:` in production, and enforce connect/read timeouts + response size caps.

---

### 🟠 HIGH

6. **Living Canvas (`artifacts` & `artifact_versions`) Has Zero Backend Persistence**
   - **Location:** `src/components/shell/LivingCanvas.tsx`, `src/stores/useWorkspaceStore.ts`, `src/lib/db/queries.ts`
   - **Cause:** Supabase tables `artifacts` and `artifact_versions` exist in `0001_initial_schema.sql:104-128`, but zero API routes or `queries.ts` functions read or write them.
   - **Fix (Phase 4):** Add `/api/artifacts` CRUD + version snapshot persistence in `queries.ts`, hydrate on thread open, and support server-backed share links.

7. **Cross-Instance Stale BYOK Key Cache & Missing `key_version` Rotation**
   - **Location:** `src/lib/server/runtime-cache.ts:28-36`, `src/lib/db/queries.ts:220-284`, `supabase/migrations/0001_initial_schema.sql:44-56`
   - **Cause:** `byokKeyCache` keys by `${userId}:${provider}` only. Updating or deleting a key in serverless instance A does not invalidate instance B's 60s cache.
   - **Fix (Phase 1 & 2):** Add `key_version` to `user_api_keys` and key decrypted cache entries by `(userId, provider, key_version, updated_at)`.

8. **Orchestrator Classifier Uses 260ms Timeout, Zero Retries, and Hides `heuristic` Source**
   - **Location:** `src/lib/ai/orchestrator.ts:383-430`
   - **Cause:** `AbortSignal.timeout(260)` causes nearly every real LLM classification call to time out and fall back silently without tagging `source: "heuristic"` in `routing_logs` or UI.
   - **Fix (Phase 3):** Increase routing timeout to `2.5s` with 1 retry, run in parallel with context loading, bypass on explicit model selection, and explicitly tag `source: "llm" | "heuristic"` in UI & `routing_logs`.

9. **Rate Limiter Missing IP Scoping, Per-User Concurrent Stream Cap, and Distributed Token Tracking**
   - **Location:** `src/lib/security/rate-limit.ts:135-220`, `src/app/api/chat/route.ts:127`, `src/app/api/compare/route.ts:127`
   - **Cause:** Only rate-limits by `userId:route`, no IP component, no max-2 concurrent stream cap per user, and `enhance`/`search`/`upload` lack unified budgets.
   - **Fix (Phase 1):** Scope by `userId` + IP across `chat`, `compare`, `studio`, `upload`, `keys/test`, and `enhance`, and enforce max 2 active concurrent chat/compare streams per user.

10. **Chat Double-Submit / Multi-Tab Duplication & Missing Concurrency Guard**
    - **Location:** `src/app/api/chat/route.ts:216-313`, `supabase/migrations/0001_initial_schema.sql:87-101`
    - **Cause:** No `clientMessageId` unique constraint or per-thread active-turn lock; double-clicks or dual-tab submits can spawn duplicate upstream LLM calls and double-bill BYOK keys.
    - **Fix (Phase 1 & 4):** Add `client_message_id` unique index on `messages` and per-thread in-flight lock.

11. **Anthropic Discovery Header Outdated & `/api/models/live` Spoofs Catalog When Keyless**
    - **Location:** `src/app/api/models/live/route.ts:132, 218-234`
    - **Cause:** Uses `'anthropic-version': '2023-06-01'` instead of `'2026-10-21'`, has no 5-minute SWR cache, and returns static `MODEL_CATALOG` when no keys exist.
    - **Fix (Phase 2):** Update `anthropic-version` to `2026-10-21`, return empty live list + honest `missing_key` status when keyless, and implement unified provider adapters with 5m SWR + `"Fetch Live Models"` bypass.

12. **Kling Video Polling Path Bug & Missing Storage Mirroring / Webhook / Reaper**
    - **Location:** `src/lib/ai/kling.ts:405-408`, `src/app/api/studio/jobs/[id]/route.ts:56-109, 162-175`
    - **Cause:** `pollKlingTaskStatus` hardcodes `videos/text2video/${taskId}` even for `image2video` (`i2v`) tasks; `cancel` does not call Kling cancel API; completed URLs are not mirrored to Supabase Storage before expiration; no webhook verification or stuck-job reaper exists.
    - **Fix (Phase 4):** Fix endpoint routing (`image2video` vs `text2video`), mirror outputs to Supabase Storage with signed URLs, add webhook/polling verification + reaper route.

13. **Settings Toggles, Budget Caps, and "Delete All Data" Are Client-Only**
    - **Location:** `src/app/(workspace)/settings/page.tsx:766-840, 1564-1606`, `src/components/settings/UsageDashboardTab.tsx:378-474`, `src/components/chat/ContextParamsDrawer.tsx`
    - **Cause:** `routingPolicy`, `privacyMode`, `budgetCapUsd`, `dailyBudgetCapUsd`, `ambientMotion`, `reducedMotionOverride`, `threadSystemPrompt`, `pinnedContext`, and `emptyTrash` only mutate local Zustand state (`localStorage`) without persisting to Supabase or enforcing budgets server-side.
    - **Fix (Phase 1, 3, 4):** Extend `profiles` & `/api/profile` + `/api/threads`, enforce server-side budget circuit breakers, sync across tabs via `storage`/`BroadcastChannel`, and wire real server data deletion.

14. **Zustand `persist` Missing `version`, `migrate`, and `QuotaExceededError` Guard**
    - **Location:** `src/stores/useWorkspaceStore.ts:3751-3753`
    - **Cause:** Unversioned `localStorage` storage will crash in Safari Private Mode or corrupt state on schema evolution.
    - **Fix (Phase 5):** Add `version`, `migrate`, and `try/catch` storage adapter.

---

### 🟡 MEDIUM

15. **Missing `export const runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, `maxDuration`, and SSE Heartbeats**
    - **Location:** `src/app/api/chat/route.ts`, `src/app/api/compare/route.ts`
    - **Fix (Phase 4):** Declare explicit route segment configs (`nodejs`, `force-dynamic`, `maxDuration`) and emit periodic `: ping\n\n` SSE keep-alives in `/api/chat` (currently only `/api/compare` emits byte-0 `: ping`).

16. **Initial Byte-0 SSE `meta` Frame Hardcodes `keySource: 'mock'`**
    - **Location:** `src/app/api/chat/route.ts:262`
    - **Fix (Phase 4):** Omit or mark `'resolving'` in initial byte-0 `meta` until `streamWithFallback` resolves the real `keySource`.

17. **PDF Extraction Has No Page Cap**
    - **Location:** `src/lib/ai/rag.ts:182-190`
    - **Cause:** `extractText(pdf, { mergePages: true })` parses arbitrary page counts in memory.
    - **Fix (Phase 4):** Enforce configurable page & extracted-character caps.

18. **Missing Composite Indexes (`messages(user_id, created_at DESC)`) & Single-RPC Bootstrap**
    - **Location:** `supabase/migrations/0006_roadmap_10_10_core.sql`, `src/lib/db/queries.ts:1187-1289, 2790-2809`
    - **Cause:** `getUserUsageAnalytics` queries `messages` filtered by `(user_id, role)` ordered by `created_at DESC` without a `(user_id, created_at DESC)` index; `ensureUserBootstrap` issues multiple roundtrips.
    - **Fix (Phase 1):** Add `idx_messages_user_created` and `get_workspace_bootstrap(p_user_id)` RPC, plus pooled singleton Supabase client with bounded timeout.

19. **Workspaces DB Default Color Uses `#6366F1` (Violates Brand Palette Rule)**
    - **Location:** `supabase/migrations/0001_initial_schema.sql:64`
    - **Fix (Phase 1):** Migrate default `workspaces.color` to Signal Vermilion `'#E04422'`.

20. **Pricing Table Lacks Tiered Long-Context Thresholds & Returns `0` Instead of `null` for Unknowns**
    - **Location:** `src/lib/ai/registry.ts:829-839`
    - **Fix (Phase 2):** Support tiered pricing (e.g. OpenAI >272K, Claude Haiku 5.5 >100K) and return `null` (displayed as `"n/a"`) for unknown models.

21. **RLS Policies in `0001_initial_schema.sql` Lack Explicit `TO authenticated` + `IS NOT NULL` Guard**
    - **Location:** `supabase/migrations/0001_initial_schema.sql:206-231`
    - **Fix (Phase 1):** Align `0001` tables (`profiles`, `user_api_keys`, `workspaces`, `threads`, `messages`, `artifacts`, `artifact_versions`, `document_chunks`, `storage.objects`) with `0006` strict policy pattern and verify via negative RLS tests.

22. **Duplicate Command Definitions & Missing Error Boundaries on `MessageCard` / Markdown / Mermaid**
    - **Location:** `src/components/shell/CommandPalette.tsx`, `src/components/chat/MessageCard.tsx`
    - **Fix (Phase 5):** Create `src/lib/commands/registry.ts` and wrap `MessageCard` / Markdown / Mermaid in `LocalErrorBoundary` with `"View Raw Text"` fallback.

---

### 🟢 LOW

23. **Empty `catch(_) {}` Blocks in Canvas Bridge Script**
    - **Location:** `src/lib/security/sanitize.ts:104, 132`
    - **Fix (Phase 4/5):** Replace with explicit safe comment or minimal fallback reporting + origin-checked `postMessage`.

24. **`testProviderConnection` for `kling` Does Not Probe Live Endpoint**
    - **Location:** `src/lib/ai/router.ts:1088-1107`
    - **Fix (Phase 2):** Validate JWT against a lightweight read-only Kling endpoint (e.g. task list/account check) instead of only checking string length.

25. **Voice Dictation Button Clickable in Unsupported Browsers**
    - **Location:** `src/components/chat/UnifiedComposer.tsx:1556-1588`
    - **Fix (Phase 5):** Disable with tooltip `"Voice input not supported in this browser"` when `SpeechRecognition` is unavailable.

26. **Node Module-Type Warning When Running `scripts/smoke-live.ts`**
    - **Location:** `scripts/smoke-live.ts`
    - **Note:** Non-blocking Node 26 warning (`MODULE_TYPELESS_PACKAGE_JSON`); can add `--experimental-strip-types` or `.mts` if desired, or keep `.ts` per spec.
