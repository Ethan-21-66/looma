import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../route';

describe('GET /api/health', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('returns 200 healthy with database, auth, and boolean provider statuses without leaking secrets', async () => {
    process.env.SUPABASE_MOCK_MODE = 'true';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://your-project.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'eyJ...';
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = 'pk_test_demo_123456';
    process.env.CLERK_SECRET_KEY = 'sk_test_demo_secret_123456';
    process.env.GEMINI_API_KEY = 'AIzaSySecretHealthTestKey12345';
    process.env.GROQ_API_KEY = 'gsk_test_groq_key_123456';
    process.env.MISTRAL_API_KEY = 'mistral_test_key_123456';
    process.env.COHERE_API_KEY = 'cohere_test_key_123456';
    delete process.env.LOOMA_BACKEND_URL;
    delete process.env.NEXT_PUBLIC_BACKEND_URL;

    const res = await GET();
    const body = await res.json();
    const raw = JSON.stringify(body);

    expect(res.status).toBe(200);
    expect(res.headers.get('x-request-id')).toBeTruthy();
    expect(body.ok).toBe(true);
    expect(typeof body.version).toBe('string');
    expect(typeof body.latencyMs).toBe('number');
    expect(body.status).toBe('healthy');
    expect(body.database).toBe('mocked');
    expect(body.mode).toBe('local-fallback');
    expect(body.checks?.db?.ok).toBe(true);
    expect(body.checks?.env?.mockMode).toBe(true);
    expect(body.checks?.backend?.configured).toBe(false);
    expect(body.checks?.backend?.status).toBe('unconfigured');
    expect(body.auth).toEqual({ configured: true, mode: 'clerk-dev' });
    expect(body.providers.gemini).toBe(true);
    expect(body.providers.groq).toBe(true);
    expect(body.providers.mistral).toBe(true);
    expect(body.providers.cohere).toBe(true);
    expect(typeof body.timestamp).toBe('string');

    // Never leak secret values
    expect(raw).not.toContain('AIzaSySecretHealthTestKey12345');
    expect(raw).not.toContain('gsk_test_groq_key_123456');
    expect(raw).not.toContain('mistral_test_key_123456');
    expect(raw).not.toContain('cohere_test_key_123456');
    expect(raw).not.toContain('sk_test_demo_secret_123456');
  });
});
