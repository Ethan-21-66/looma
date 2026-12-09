import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acquireStreamSlot,
  acquireThreadTurnLock,
  buildRateLimitKey,
  checkRateLimit,
  checkRateLimitAsync,
  extractClientIp,
  getRateLimitBackend,
  getRateLimitConfigForBucket,
  MAX_CONCURRENT_STREAMS,
  recordTokenUsage,
  releaseStreamSlot,
  releaseThreadTurnLock,
  resetRateLimiterForTests,
} from '../rate-limit';

describe('Per-user sliding-window rate limiter', () => {
  beforeEach(() => {
    resetRateLimiterForTests();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('allows requests under the sliding window limit and blocks when exceeded', () => {
    let now = 100_000;
    const config = {
      maxRequestsPerWindow: 2,
      maxTokensPerWindow: 1000,
      windowMs: 60_000,
      now: () => now,
    };

    const first = checkRateLimit('user-1', config);
    expect(first.allowed).toBe(true);
    expect(first.remainingRequests).toBe(1);

    now += 20_000;
    const second = checkRateLimit('user-1', config);
    expect(second.allowed).toBe(true);
    expect(second.remainingRequests).toBe(0);

    // Still inside 60s window from first (100_000) & second (120_000)
    now += 10_000;
    const third = checkRateLimit('user-1', config);
    expect(third.allowed).toBe(false);
    expect(third.reason).toBe('request_limit_exceeded');
    expect(third.retryAfterSeconds).toBe(30);

    // Advance past first timestamp (160_001) -> sliding window frees 1 slot cleanly
    now += 30_001;
    const fourth = checkRateLimit('user-1', config);
    expect(fourth.allowed).toBe(true);
    expect(fourth.remainingRequests).toBe(0);
  });

  it('blocks when token budget in the sliding window is exhausted', () => {
    const config = {
      maxRequestsPerWindow: 20,
      maxTokensPerWindow: 500,
      windowMs: 60_000,
    };

    recordTokenUsage('user-2', 500, config);
    const result = checkRateLimit('user-2', config);

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('token_limit_exceeded');
    expect(result.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('uses in-memory fallback when Upstash env vars are absent and uses atomic Upstash Lua EVAL when configured', async () => {
    expect(getRateLimitBackend()).toBe('memory');

    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://example-redis.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'upstash-test-token');
    expect(getRateLimitBackend()).toBe('upstash-redis');

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ result: [1, 0, 1, 0, 0] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ result: [0, 1, 5, 0, 17_000] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', mockFetch);

    const allowed = await checkRateLimitAsync('user-redis:chat', {
      maxRequestsPerWindow: 5,
      windowMs: 60_000,
    });
    expect(allowed.allowed).toBe(true);
    expect(allowed.remainingRequests).toBe(3);
    expect(allowed.backend).toBe('upstash-redis');
    const firstBody = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body));
    expect(firstBody[0]).toBe('EVAL');

    const blocked = await checkRateLimitAsync('user-redis:chat', {
      maxRequestsPerWindow: 5,
      windowMs: 60_000,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('request_limit_exceeded');
    expect(blocked.retryAfterSeconds).toBe(17);
  });

  it('enforces distributed thread turn locks with clean release', async () => {
    const lock1 = await acquireThreadTurnLock('user_1:thread_1');
    expect(lock1.acquired).toBe(true);
    const lock2 = await acquireThreadTurnLock('user_1:thread_1');
    expect(lock2.acquired).toBe(false);

    await releaseThreadTurnLock('user_1:thread_1', lock1.lockToken);
    const lock3 = await acquireThreadTurnLock('user_1:thread_1');
    expect(lock3.acquired).toBe(true);
    await releaseThreadTurnLock('user_1:thread_1', lock3.lockToken);
  });

  it('scopes rate limit keys by userId + IP + bucket and enforces max-2 concurrent streams', async () => {
    const req = new Request('http://localhost/api/chat', {
      headers: { 'x-forwarded-for': '203.0.113.10, 10.0.0.1' },
    });
    const ip = extractClientIp(req);
    expect(ip).toBe('203.0.113.10');
    expect(
      buildRateLimitKey({ userId: 'user_abc', ip, bucket: 'enhance' })
    ).toBe('user_abc:203.0.113.10:enhance');
    expect(getRateLimitConfigForBucket('keys/test').maxRequestsPerWindow).toBe(12);

    const slot1 = await acquireStreamSlot('user_abc');
    const slot2 = await acquireStreamSlot('user_abc');
    const slot3 = await acquireStreamSlot('user_abc');

    expect(slot1.allowed).toBe(true);
    expect(slot2.allowed).toBe(true);
    expect(slot3.allowed).toBe(false);
    expect(slot3.limit).toBe(MAX_CONCURRENT_STREAMS);
    expect(slot3.retryAfterSeconds).toBeGreaterThan(0);

    await releaseStreamSlot('user_abc', slot1.leaseId);
    const slot4 = await acquireStreamSlot('user_abc');
    expect(slot4.allowed).toBe(true);
    await releaseStreamSlot('user_abc', slot2.leaseId);
    await releaseStreamSlot('user_abc', slot4.leaseId);
  });
});
