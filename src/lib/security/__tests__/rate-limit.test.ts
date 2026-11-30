import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkRateLimit,
  recordTokenUsage,
  resetRateLimiterForTests,
} from '../rate-limit';

describe('Per-user rate limiter', () => {
  beforeEach(() => {
    resetRateLimiterForTests();
  });

  it('allows requests under the per-minute limit and blocks when exceeded', () => {
    const config = { maxRequestsPerWindow: 2, maxTokensPerWindow: 1000, windowMs: 60_000 };

    const first = checkRateLimit('user-1', config);
    expect(first.allowed).toBe(true);
    expect(first.remainingRequests).toBe(1);

    const second = checkRateLimit('user-1', config);
    expect(second.allowed).toBe(true);
    expect(second.remainingRequests).toBe(0);

    const third = checkRateLimit('user-1', config);
    expect(third.allowed).toBe(false);
    expect(third.reason).toBe('request_limit_exceeded');
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('blocks when token budget in the active window is exhausted', () => {
    const config = { maxRequestsPerWindow: 20, maxTokensPerWindow: 500, windowMs: 60_000 };

    recordTokenUsage('user-2', 500, config);
    const result = checkRateLimit('user-2', config);

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('token_limit_exceeded');
  });

  it('resets counters after window elapses', () => {
    let now = 1_000_000;
    const config = {
      maxRequestsPerWindow: 1,
      maxTokensPerWindow: 1000,
      windowMs: 60_000,
      now: () => now,
    };

    expect(checkRateLimit('user-3', config).allowed).toBe(true);
    expect(checkRateLimit('user-3', config).allowed).toBe(false);

    now += 61_000;
    expect(checkRateLimit('user-3', config).allowed).toBe(true);
  });
});
