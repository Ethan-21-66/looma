# Looma Workspace Project Rules

These rules apply unconditionally across `/Users/saksham/Switchyard/looma/` (`@agy-customizations`).

## 1. Visual Design System & Single `z-index` Scale
- Preserve the **Obsidian Studio** dark theme (`--bg-canvas: #0A0B0D`, `--bg-surface: #111317`, `--bg-subtle: #181B20`, `--text-primary: #F3F2EE`, `--accent-primary: #FF5630`) and **Warm Studio Paper** light theme (`--bg-canvas: #F6F5F0`, `--bg-surface: #FFFFFF`, `--bg-subtle: #EFECE6`, `--text-primary: #141413`, `--accent-primary: #E04422`).
- Use Geist/Inter sans with `tabular-nums` monospace micro-labels and `1px` hairlines (`--border-hairline`). Never introduce purple/indigo (`#6366F1`) accents or generic template gradients.
- Single `z-index` scale across the entire UI (define and use via CSS custom properties / exact classes):
  - `base`: `0` (`--z-base: 0`)
  - `sticky`: `20` (`--z-sticky: 20`)
  - `drawer`: `30` (`--z-drawer: 30`)
  - `popover`: `40` (`--z-popover: 40`)
  - `modal`: `50` (`--z-modal: 50`)
  - `tour`: `60` (`--z-tour: 60`)
  - `toast`: `70` (`--z-toast: 70`)
- All dropdowns, popovers, dialogs, and sheets MUST use opaque `bg-[var(--bg-surface)]` with `opacity-100` and uniform elevation shadow tokens so underlying content never bleeds through.

## 2. Security Invariants
- NEVER expose `SUPABASE_SERVICE_ROLE_KEY`, `BYOK_ENCRYPTION_SECRET`, raw API keys, or OAuth tokens in client bundles, logs, error responses, or screenshots.
- Enforce Row-Level Security (RLS) on every Postgres table using `public.requesting_user_id()`.
- Encrypt user BYOK keys server-side with AES-256-GCM (`iv` + `auth_tag`), return only masked `keyHint` metadata after save, and never return plaintext keys from GET endpoints.
- Sanitize rendered Markdown/Mermaid/HTML preview content and preserve CSP headers and SSRF URL guards (`validateProviderBaseUrl`).

## 3. Performance Invariants
- Never serialize independent pre-stream async work in API routes (`auth()` + body parse + bootstrap/RAG/web search MUST run concurrently via `Promise.all([...])`).
- Keep decrypted BYOK keys and `ensureUserBootstrap` cached in bounded 60s TTL LRU server cache (`src/lib/server/runtime-cache.ts`), invalidated immediately on `/api/keys`, `/api/profile`, `/api/models`, and workspace mutations.
- Never dispatch unthrottled per-token Zustand store updates; coalesce streaming chunks at `~30fps` (`33ms` rAF via `src/lib/ai/stream-coalescer.ts`).
- Never use `select('*')` on Supabase list/sidebar endpoints; select strict column subsets with explicit limits/cursors.
- Never apply full-screen animated `blur(>40px)` filters that stall Safari compositing.

## 4. Active Model Catalog Invariant
- Strictly ship ONLY active production models:
  - Google Gemini: `gemini-4-hydrogen` (default), `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.8-flash`, `gemini-3.5-flash-lite` (default orchestrator)
  - OpenAI: `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6-luna`
  - Anthropic: `claude-sonnet-5-5`, `claude-opus-5-5`, `claude-haiku-5-5`
  - OpenRouter & Custom/Local OpenAI-compatible endpoints + Kling Studio
- Keep `normalizeModelId()` mapping retired legacy IDs (`gemini-2.5-*`, `gemini-1.5-*`, `gemini-2.0-*`, `gemini-4-argon`, `claude-sonnet-4`, `gpt-4o`, etc.) to `gemini-4-hydrogen`.

## 5. Approved Stack & Tooling Policy
- Always use Next.js 16 App Router (Vercel preview deployments until approved), Clerk, Supabase Postgres/pgvector/RLS/Storage, Tailwind v4, Zustand, Kling AI (server route only), Tavily (server route only), `@sentry/nextjs`, Context7, and Vitest/browser checks.
- NEVER introduce or migrate to Auth0, MongoDB, Firebase, Databricks, Netlify, Cloudflare, Railway, WordPress, Wix, or Docusign.
- Git workflow: ask before remote pushes or GitHub writes; use one isolated branch per phase (starting with `feat/phase-0-1-foundation`).
