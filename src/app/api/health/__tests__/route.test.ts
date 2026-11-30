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

    const res = await GET();
    const body = await res.json();
    const raw = JSON.stringify(body);

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.status).toBe('healthy');
    expect(body.database).toBe('mocked');
    expect(body.mode).toBe('local-fallback');
    expect(body.auth).toEqual({ configured: true, mode: 'clerk-dev' });
    expect(body.providers.gemini).toBe(true);
    expect(typeof body.timestamp).toBe('string');

    // Never leak secret values
    expect(raw).not.toContain('AIzaSySecretHealthTestKey12345');
    expect(raw).not.toContain('sk_test_demo_secret_123456');
  });
});
