import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requireApiContext } from '@/lib/api/auth-guard';
import {
  jsonErrorResponse,
  LoomaApiError,
  normalizeProviderError,
} from '@/lib/api/errors';
import { isUsableKey } from '@/lib/ai/router';
import {
  isPlaceholderValue,
  PLACEHOLDER_MARKERS,
  resolveArizeEnv,
  validateEnvDiagnostics,
} from '@/lib/env';
import { getRateLimitBackend, resetRateLimiterForTests } from '@/lib/security/rate-limit';
import { resolveSentryDsn } from '@/lib/security/sentry-scrub';
import { emitStructuredLog } from '@/lib/telemetry/logger';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

describe('Phase 1 Foundations: Env, Errors, Logger, Auth/Origin Guard & 0008 Schema', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimiterForTests();
    vi.stubEnv('SUPABASE_MOCK_MODE', 'true');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('reports missing production env diagnostics cleanly without echoing secret values', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SUPABASE_MOCK_MODE', 'false');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://your-project.supabase.co');
    vi.stubEnv('BYOK_ENCRYPTION_SECRET', 'short-bad-secret');

    const diag = validateEnvDiagnostics();
    expect(diag.ok).toBe(false);
    expect(diag.missingRequired).toContain('NEXT_PUBLIC_SUPABASE_URL');
    expect(diag.invalid.some((i) => i.key === 'BYOK_ENCRYPTION_SECRET')).toBe(
      true
    );
    expect(JSON.stringify(diag)).not.toContain('short-bad-secret');
  });

  it('normalizes provider errors into unified taxonomy and sets x-request-id without leaking secrets', async () => {
    const err = normalizeProviderError(
      new Error('429 Resource Exhausted for AIzaSyLeakSecret987654321'),
      { provider: 'gemini', requestId: 'req-phase1-1234' }
    );
    expect(err.code).toBe('RATE_LIMITED');
    expect(err.retryable).toBe(true);
    expect(err.status).toBe(429);
    expect(err.message).not.toContain('AIzaSyLeakSecret987654321');

    const quotaErr = normalizeProviderError(
      new LoomaApiError({
        code: 'QUOTA_EXCEEDED',
        message: 'Insufficient quota',
        provider: 'openai',
        status: 429,
        requestId: 'req-phase1-5678',
      })
    );
    const res = jsonErrorResponse(quotaErr);
    expect(res.status).toBe(429);
    expect(res.headers.get('x-request-id')).toBe('req-phase1-5678');
    const body = await res.json();
    expect(body.code).toBe('QUOTA_EXCEEDED');
    expect(body.provider).toBe('openai');
  });

  it('enforces Clerk server auth (401), cross-origin CSRF guard (403), and per-bucket rate limits (429)', async () => {
    mockAuth.mockResolvedValue({ userId: null });
    const unauth = await requireApiContext(
      new Request('https://app.looma.dev/api/enhance', { method: 'POST' }),
      { bucket: 'enhance' }
    );
    expect(unauth.ok).toBe(false);
    if (!unauth.ok) {
      expect(unauth.response.status).toBe(401);
      const body = await unauth.response.json();
      expect(body.code).toBe('AUTH_REQUIRED');
    }

    mockAuth.mockResolvedValue({ userId: 'user_guard_1' });
    const crossOrigin = await requireApiContext(
      new Request('https://app.looma.dev/api/enhance', {
        method: 'POST',
        headers: { origin: 'https://evil.example.com' },
      }),
      { bucket: 'enhance' }
    );
    expect(crossOrigin.ok).toBe(false);
    if (!crossOrigin.ok) {
      expect(crossOrigin.response.status).toBe(403);
      const body = await crossOrigin.response.json();
      expect(body.code).toBe('FORBIDDEN');
    }

    const sameOrigin = await requireApiContext(
      new Request('https://app.looma.dev/api/enhance', {
        method: 'POST',
        headers: { origin: 'https://app.looma.dev' },
      }),
      { bucket: 'enhance' }
    );
    expect(sameOrigin.ok).toBe(true);

    // Exhaust keys/test bucket override (limit 1)
    const first = await requireApiContext(
      new Request('https://app.looma.dev/api/providers/test', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.7' },
      }),
      { bucket: 'keys/test', maxRequestsOverride: 1 }
    );
    expect(first.ok).toBe(true);

    const limited = await requireApiContext(
      new Request('https://app.looma.dev/api/providers/test', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.7' },
      }),
      { bucket: 'keys/test', maxRequestsOverride: 1 }
    );
    expect(limited.ok).toBe(false);
    if (!limited.ok) {
      expect(limited.response.status).toBe(429);
      expect(limited.response.headers.get('Retry-After')).toBeTruthy();
      const body = await limited.response.json();
      expect(body.code).toBe('RATE_LIMITED');
    }
  });

  it('redacts secrets and privacyMode prompt payloads in structured logs', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    emitStructuredLog('warn', 'test.log', {
      requestId: 'req-log-1',
      apiKey: 'sk-super-secret-value',
      prompt: 'Confidential medical notes here',
      privacyMode: true,
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const loggedJson = String(warnSpy.mock.calls[0]?.[0] ?? '');
    expect(loggedJson).toContain('[REDACTED]');
    expect(loggedJson).toContain('[REDACTED_PRIVACY_MODE]');
    expect(loggedJson).not.toContain('sk-super-secret-value');
    expect(loggedJson).not.toContain('Confidential medical notes here');
  });

  it('includes strict RLS, atomic ledger RPC, bootstrap RPC, composite indexes & rollback notes in 0008 SQL migration', () => {
    const sqlPath = path.join(
      process.cwd(),
      'supabase/migrations/0008_phase1_foundations_atomic_schema.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.usage_ledger');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.record_usage_ledger_atomic');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_workspace_bootstrap');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.match_document_chunks');
    expect(sql).toContain('p_user_id TEXT DEFAULT NULL');
    expect(sql).toContain('TO authenticated');
    expect(sql).toContain('idx_messages_user_client_msg');
    expect(sql).toContain('idx_messages_user_created');
    expect(sql).toContain('ROLLBACK NOTES');

    const sql0013Path = path.join(
      process.cwd(),
      'supabase/migrations/0013_phase7_revoke_anon_rpc_execute.sql'
    );
    const sql0013 = fs.readFileSync(sql0013Path, 'utf8');
    expect(sql0013).toContain('REVOKE ALL ON FUNCTION public.get_workspace_bootstrap');
    expect(sql0013).toContain('FROM PUBLIC, anon, authenticated');
    expect(sql0013).toContain('REVOKE ALL ON FUNCTION public.record_usage_ledger_atomic');
  });

  it('rejects local-mock keys and treats [SENSITIVE] placeholders cleanly', () => {
    expect(isPlaceholderValue('eyJ-local-mock-service-role-key')).toBe(true);
    expect(PLACEHOLDER_MARKERS).toContain('local-mock');
    expect(PLACEHOLDER_MARKERS).toContain('[SENSITIVE]');
    expect(isPlaceholderValue('[SENSITIVE]')).toBe(true);
    expect(isUsableKey('[SENSITIVE]')).toBe(false);

    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SUPABASE_MOCK_MODE', 'false');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://real-project.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'sb_publishable_real_anon_key_123456');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_real_service_key_123456');
    vi.stubEnv('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', 'pk_test_real_clerk_123456');
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_real_clerk_secret_123456');
    vi.stubEnv('BYOK_ENCRYPTION_SECRET', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '[SENSITIVE]');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '[SENSITIVE]');
    vi.stubEnv('OPENAI_API_KEY', '[SENSITIVE]');
    vi.stubEnv('GROQ_API_KEY', '[SENSITIVE]');
    vi.stubEnv('MISTRAL_API_KEY', '[SENSITIVE]');
    vi.stubEnv('COHERE_API_KEY', '[SENSITIVE]');
    vi.stubEnv('ARIZE_API_KEY', '[SENSITIVE]');
    vi.stubEnv('SPACE_ID', 'space_alias_12345');

    const diag = validateEnvDiagnostics();
    expect(diag.ok).toBe(true);
    expect(diag.invalid).toEqual([]);
    expect(diag.warnings.some((w) => w.includes('UPSTASH_REDIS_REST_URL'))).toBe(true);
    expect(diag.warnings.some((w) => w.includes('GROQ_API_KEY'))).toBe(true);
    expect(diag.warnings.some((w) => w.includes('MISTRAL_API_KEY'))).toBe(true);
    expect(diag.warnings.some((w) => w.includes('COHERE_API_KEY'))).toBe(true);
    expect(getRateLimitBackend()).toBe('memory');

    // ARIZE_API_KEY is [SENSITIVE], so Arize remains disabled
    expect(resolveArizeEnv()).toBeNull();

    // Real ARIZE_API_KEY + SPACE_ID fallback works
    vi.stubEnv('ARIZE_API_KEY', 'arize_live_key_123456');
    expect(resolveArizeEnv()).toEqual({
      apiKey: 'arize_live_key_123456',
      spaceId: 'space_alias_12345',
      endpoint: 'https://otlp.arize.com/v1/traces',
    });

    // ARIZE_SPACE_ID takes precedence over SPACE_ID
    vi.stubEnv('ARIZE_SPACE_ID', 'arize_space_primary');
    expect(resolveArizeEnv()?.spaceId).toBe('arize_space_primary');

    // Browser context (window defined in jsdom) strictly uses NEXT_PUBLIC_SENTRY_DSN only
    vi.stubEnv('SENTRY_DSN', 'https://srv@o1.ingest.sentry.io/2');
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://pub@o1.ingest.sentry.io/1');
    expect(resolveSentryDsn()).toBe('https://pub@o1.ingest.sentry.io/1');

    // Server context prefers SENTRY_DSN and falls back to NEXT_PUBLIC_SENTRY_DSN when SENTRY_DSN is [SENSITIVE]
    expect(resolveSentryDsn({ serverSide: true })).toBe('https://srv@o1.ingest.sentry.io/2');
    vi.stubEnv('SENTRY_DSN', '[SENSITIVE]');
    expect(resolveSentryDsn({ serverSide: true })).toBe('https://pub@o1.ingest.sentry.io/1');
  });
});
