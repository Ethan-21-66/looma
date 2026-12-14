# Looma

**Every model. One loom.** A multi-model AI workspace and console uniting adaptive prompt routing, side-by-side model comparison, a sandboxed Living Canvas, and Kling Media Studio.

---

## Key Features

- **Adaptive Smart Routing (`auto`) & Context Handoff**: Routes prompts to the optimal model via a dedicated orchestration layer (`src/lib/ai/orchestrator.ts`) with compressed mid-thread context handoff across providers (`POST /api/handoff`).
- **Multi-Provider AI Catalog**: Unified provider adapters (`src/lib/ai/adapters/`) supporting Google Gemini, OpenAI, Anthropic, OpenRouter, Groq, Mistral, Cohere, and custom OpenAI-compatible endpoints (SSRF-guarded via `validateProviderBaseUrlStrict`), plus live model discovery (`GET /api/models/live`).
- **Split Compare Arena & Synthesis**: Stream parallel responses side by side (`POST /api/compare`) and evaluate or synthesize answers (`POST /api/compare/eval`).
- **Living Canvas**: Interactive code/HTML/Mermaid artifact editor and sandboxed preview (`src/components/canvas/`, `src/components/shell/LivingCanvas.tsx`) with version history and export support (including Google Docs export).
- **Kling Media Studio**: Async image and video generation console (`/studio`, `POST /api/studio/jobs`, `POST /api/studio/webhooks/kling`) with job polling, stale-job reaper, aspect-ratio/style controls, and media gallery.
- **Encrypted BYOK Vault & Spend Controls**: Per-user Bring-Your-Own-Key storage encrypted server-side with AES-256-GCM (`iv` + `auth_tag`), spend budget tracking (`usage_ledger` + `record_usage_ledger_atomic` RPC), masked key hints, and privacy-mode log redaction.
- **Document RAG & Web Search**: File upload validation (`src/lib/security/upload-guard.ts`), `unpdf` extraction, `pgvector` semantic chunk matching (`match_document_chunks`), and Tavily web search with citations.
- **Server-Only Python Backend Bridge**: Optional Next.js server-to-server bridge (`src/lib/backend/client.ts`) authenticating to the FastAPI orchestration service via `LOOMA_BACKEND_URL` and `LOOMA_BACKEND_SHARED_SECRET` (`X-Looma-Service-Token`) — never exposed to browser bundles.
- **Accessible Studio UI**: Obsidian Studio (dark) and Warm Studio Paper (light) themes, 30fps rAF stream coalescing (`src/lib/ai/stream-coalescer.ts`), command palette, slash commands, and keyboard shortcuts.

---

## Tech Stack

- **Framework**: Next.js 16 (App Router, Turbopack, `cacheComponents`), React 19, TypeScript
- **Styling & UI**: Tailwind CSS v4, `@base-ui/react`, `lucide-react`, `sonner`, `next-themes`, Shiki, KaTeX, Mermaid
- **State**: Zustand (`src/stores/useWorkspaceStore.ts`)
- **Auth**: Clerk (`@clerk/nextjs`) with middleware `x-request-id` tracing (`src/proxy.ts`) and Svix webhook sync
- **Database & Storage**: Supabase (Postgres, `pgvector`, Row-Level Security via `public.requesting_user_id()`, Storage)
- **AI & Media SDKs**: Vercel AI SDK (`ai`, `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/openai-compatible`), `@google/genai`, `@tavily/core`, Kling AI JWT client
- **Security & Infra**: AES-256-GCM BYOK encryption, DOMPurify, CSP headers, optional Upstash Redis rate limiting, optional VirusTotal upload scanning
- **Observability**: `@sentry/nextjs` (with secret scrubbing), structured JSON logger, optional Arize AX OTLP tracing
- **Testing & Quality**: Vitest, Testing Library, Playwright, `@axe-core/playwright`, ESLint 9
- **Python Orchestration Service (`backend/`)**: Python `>= 3.11`, FastAPI, Uvicorn, LiteLLM, SQLite ledger, OS Keyring, PyWebView (optional), Pytest

> **Deployment & Bridge Architecture:** The Vercel deployment runs the Next.js 16 App Router application (`src/app/api/`) + Supabase at the repository root. The `backend/` directory houses the Python/FastAPI orchestration service (`continuum-orchestrator`), which can run standalone/desktop locally or connect to Next.js exclusively over the server-only bridge (`LOOMA_BACKEND_URL` + `LOOMA_BACKEND_SHARED_SECRET`).

---

## Prerequisites

- **Node.js** `>= 20` (CI runs Node `22`) and **npm**
- **Python** `>= 3.11` (needed to run or test the `backend/` orchestration service)
- **Clerk** application (publishable & secret keys)
- **Supabase** project with `pgvector` enabled (or `SUPABASE_MOCK_MODE=true` for offline UI development)
- At least one AI provider API key (e.g., `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `OPENROUTER_API_KEY`) — or add user-scoped keys via **Settings** (BYOK)

---

## Local Setup

### Frontend (Next.js 16 at Repo Root)

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   ```bash
   cp .env.example .env.local
   ```
   Fill in your Clerk, Supabase, and provider keys in `.env.local`. Generate a 32-byte hex secret for `BYOK_ENCRYPTION_SECRET`:
   ```bash
   openssl rand -hex 32
   ```
   > **Local UI boot without Supabase:** In non-production environments, you can set `SUPABASE_MOCK_MODE=true` in `.env.local` to run the UI against the local mock fallback.

3. **Apply Supabase database migrations**
   Run the SQL migrations in `supabase/migrations/` in numeric order (`0001_initial_schema.sql` through `0014_vercel_prod_upgrades.sql`) via the Supabase SQL Editor or Supabase CLI (`supabase db push`).

4. **Start the development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

### Python Orchestration Service (`backend/`)

1. **Create the virtual environment, install dependencies, and start the FastAPI server**
   ```bash
   cd backend && python3 -m venv .venv && .venv/bin/pip install -e ".[api,dev]" && ./start.sh
   ```
   - On Windows PowerShell, activate `.venv\Scripts\Activate.ps1`, install `pip install -e ".[api,dev]"`, and run `.\start.ps1`.
   - For native desktop window support, install `.[api,desktop,dev]` and pass `--desktop`.

2. **Run the Python test suite**
   ```bash
   cd backend && .venv/bin/pytest -q
   ```

---

## Environment Variables

See [`.env.example`](.env.example) and [`backend/.env.example`](backend/.env.example) for full templates. Variable validation is enforced in `src/lib/env.ts`.

### Core Application, Auth, Database & Security

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | Recommended | Canonical app origin for CSRF origin checks and share links |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes (prod) | Clerk publishable key |
| `CLERK_SECRET_KEY` | Yes (prod) | Clerk server secret key |
| `CLERK_WEBHOOK_SIGNING_SECRET` | Recommended | Svix signing secret for `POST /api/webhooks/clerk` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | No (default `/sign-in`) | Clerk sign-in route path |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | No (default `/sign-up`) | Clerk sign-up route path |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` | No (default `/workspace`) | Post sign-in redirect |
| `NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL` | No (default `/workspace`) | Post sign-up redirect |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes (prod) | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes (prod) | Supabase anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes (prod) | Supabase service role key (server-only) |
| `SUPABASE_MOCK_MODE` | No (default `false`) | Enables local mock fallback in non-production environments |
| `BYOK_ENCRYPTION_SECRET` | Yes (prod) | 64-char hex string (or `>= 32` chars) for AES-256-GCM BYOK encryption |

### Server-Only Python Backend Bridge

Never expose backend URLs or secrets via `NEXT_PUBLIC_*` variables. All Next.js → FastAPI communication happens server-side in `src/lib/backend/client.ts`.

| Variable | Required | Description |
|---|---|---|
| `LOOMA_BACKEND_URL` | Optional | Server-only base URL for the FastAPI orchestration service (e.g. `http://127.0.0.1:8000`) |
| `LOOMA_BACKEND_SHARED_SECRET` | Optional (Yes for bridge prod) | Shared secret sent as `X-Looma-Service-Token` between Next.js server routes and `backend/` |

### Platform AI, Search & Media Provider Fallbacks

Platform keys act as defaults when a user has not stored a personal BYOK key in Settings.

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Optional | Google Gemini API key (`GOOGLE_GENERATIVE_AI_API_KEY` also recognized) |
| `OPENAI_API_KEY` | Optional | OpenAI API key |
| `ANTHROPIC_API_KEY` | Optional | Anthropic API key |
| `OPENROUTER_API_KEY` | Optional | OpenRouter API key |
| `GROQ_API_KEY` | Optional | Groq API key |
| `MISTRAL_API_KEY` | Optional | Mistral API key |
| `COHERE_API_KEY` | Optional | Cohere API key |
| `TAVILY_API_KEY` | Optional | Tavily web search API key |
| `KLING_ACCESS_KEY` | Optional | Kling AI access key for Media Studio |
| `KLING_SECRET_KEY` | Optional | Kling AI secret key for Media Studio |
| `KLING_WEBHOOK_SECRET` | Optional | HMAC secret for `POST /api/studio/webhooks/kling` |
| `CRON_SECRET` | Optional | Bearer secret protecting the Studio job reaper endpoint |
| `GOOGLE_DOCS_ACCESS_TOKEN` | Optional | Access token for Google Docs export route |

### Optional Rate Limiting, Scanning & Observability

| Variable | Required | Description |
|---|---|---|
| `UPSTASH_REDIS_REST_URL` | Optional | Upstash Redis REST URL for distributed rate limiting (falls back to memory) |
| `UPSTASH_REDIS_REST_TOKEN` | Optional | Upstash Redis REST token |
| `VIRUSTOTAL_API_KEY` | Optional | VirusTotal API key for upload scanning |
| `NEXT_PUBLIC_SENTRY_DSN` | Optional | Sentry client/edge/server DSN |
| `SENTRY_DSN` | Optional | Server-only Sentry DSN override |
| `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` | Optional | Sentry source map upload configuration |
| `ARIZE_API_KEY` / `ARIZE_SPACE_ID` / `ARIZE_OTLP_ENDPOINT` | Optional | Arize AX OTLP trace export (`SPACE_ID` alias supported) |

---

## Usage, Scripts & PR Workflow

### Application Routes

- `/` — Interactive showcase & product overview
- `/workspace` — Primary AI chat, Auto-Route, Split Compare, and Living Canvas workspace
- `/c/[threadId]` — Direct thread view
- `/studio` — Kling AI image and video generation studio
- `/settings` — Encrypted BYOK key management, custom OpenAI-compatible providers, prompt presets, privacy mode, and usage/spend analytics

### Common Commands

```bash
# Run development server (Turbopack)
npm run dev

# Type-check with TypeScript
npm run typecheck

# Lint with ESLint
npm run lint

# Run unit & integration tests (Vitest)
npm test

# Watch unit tests
npm run test:watch

# Build production bundle
npm run build

# Start production server
npm start

# Run Playwright E2E tests (starts dev server on port 3100 if PLAYWRIGHT_BASE_URL is unset)
npm run test:e2e
```
## Authors
- Saksham
- Shivam Singla
