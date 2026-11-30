import type { ErrorEvent } from '@sentry/nextjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  resolveSentryDsn,
  scrubSensitiveString,
  scrubSentryEvent,
} from '../sentry-scrub';

describe('Sentry Secret Scrubbing & DSN Resolution', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('ignores placeholder Sentry DSNs', () => {
    process.env.NEXT_PUBLIC_SENTRY_DSN = 'https://...@sentry.io/...';
    expect(resolveSentryDsn()).toBeNull();

    process.env.NEXT_PUBLIC_SENTRY_DSN = 'https://abc123@o1.ingest.sentry.io/42';
    expect(resolveSentryDsn()).toBe('https://abc123@o1.ingest.sentry.io/42');
  });

  it('scrubs Clerk JWTs, Bearer tokens, and provider BYOK keys from strings', () => {
    const raw =
      'Failed with Bearer secretToken123, gemini=AIzaSyDemoSecretKey123456, claude=sk-ant-api03-abcdef1234, jwt=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.sig123';
    const scrubbed = scrubSensitiveString(raw);

    expect(scrubbed).not.toContain('secretToken123');
    expect(scrubbed).not.toContain('AIzaSyDemoSecretKey123456');
    expect(scrubbed).not.toContain('sk-ant-api03-abcdef1234');
    expect(scrubbed).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(scrubbed).toContain('[REDACTED]');
    expect(scrubbed).toContain('[REDACTED_KEY]');
    expect(scrubbed).toContain('[REDACTED_JWT]');
  });

  it('scrubs sensitive request headers, cookies, body fields, and user PII in ErrorEvent', () => {
    const dirtyEvent: ErrorEvent = {
      type: undefined,
      message: 'API error with key AIzaSySecretKey9999999',
      request: {
        headers: {
          authorization: 'Bearer eyJabc.def.ghi',
          cookie: '__session=clerk_secret',
          'x-api-key': 'sk-1234567890abcdef',
          'content-type': 'application/json',
        },
        cookies: { __session: 'clerk_secret' },
        data: {
          apiKey: 'sk-ant-secret-key-9999',
          prompt: 'Hello world',
        },
      },
      user: {
        id: 'user_123',
        email: 'ada@example.com',
        ip_address: '127.0.0.1',
      },
    };

    const clean = scrubSentryEvent(dirtyEvent);

    expect(clean.message).not.toContain('AIzaSySecretKey9999999');
    expect(clean.request?.headers?.authorization).toBe('[REDACTED]');
    expect(clean.request?.headers?.cookie).toBe('[REDACTED]');
    expect(clean.request?.headers?.['x-api-key']).toBe('[REDACTED]');
    expect(clean.request?.headers?.['content-type']).toBe('application/json');
    expect(clean.request?.cookies).toEqual({});
    expect((clean.request?.data as Record<string, unknown>)?.apiKey).toBe(
      '[REDACTED]'
    );
    expect(clean.user).toEqual({ id: 'user_123' });
  });
});
