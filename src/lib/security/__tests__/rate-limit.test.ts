import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkRateLimit,
  checkRateLimitAsync,
  getRateLimitBackend,
  recordTokenUsage,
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

  it('uses in-memory fallback when Upstash env vars are absent and uses Upstash Redis pipeline when configured', async () => {
    expect(getRateLimitBackend()).toBe('memory');

    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://example-redis.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'upstash-test-token');
    expect(getRateLimitBackend()).toBe('upstash-redis');

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          { result: 0 }, // zremrangebyscore
          { result: 1 }, // zcard before add -> under limit (1 < 5)
          { result: 1 }, // zadd
          { result: 1 }, // pexpire
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', mockFetch);

    const res = await checkRateLimitAsync('user-redis:chat', {
      maxRequestsPerWindow: 5,
      windowMs: 60_000,
    });
    expect(res.allowed).toBe(true);
    expect(res.backend).toBe('upstash-redis');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(String(mockFetch.mock.calls[0]?.[0])).toContain('/pipeline');
  });
});
