export interface RateLimitConfig {
  maxRequestsPerWindow?: number;
  maxTokensPerWindow?: number;
  windowMs?: number;
  now?: () => number;
}

export interface RateLimitResult {
  allowed: boolean;
  reason?: 'request_limit_exceeded' | 'token_limit_exceeded';
  remainingRequests: number;
  remainingTokens: number;
  retryAfterSeconds: number;
}

interface UserWindowBucket {
  windowStart: number;
  requests: number;
  tokens: number;
}

const DEFAULT_MAX_REQUESTS = 30;
const DEFAULT_MAX_TOKENS = 200_000;
const DEFAULT_WINDOW_MS = 60_000;

const buckets = new Map<string, UserWindowBucket>();

export function resetRateLimiterForTests(): void {
  buckets.clear();
}

function getOrResetBucket(
  userId: string,
  windowMs: number,
  currentTime: number
): UserWindowBucket {
  const existing = buckets.get(userId);
  if (!existing || currentTime - existing.windowStart >= windowMs) {
    const fresh: UserWindowBucket = {
      windowStart: currentTime,
      requests: 0,
      tokens: 0,
    };
    buckets.set(userId, fresh);
    return fresh;
  }
  return existing;
}

export function checkRateLimit(
  userId: string,
  config: RateLimitConfig = {}
): RateLimitResult {
  const maxRequests = config.maxRequestsPerWindow ?? DEFAULT_MAX_REQUESTS;
  const maxTokens = config.maxTokensPerWindow ?? DEFAULT_MAX_TOKENS;
  const windowMs = config.windowMs ?? DEFAULT_WINDOW_MS;
  const currentTime = (config.now ?? Date.now)();

  const bucket = getOrResetBucket(userId, windowMs, currentTime);
  const resetMs = Math.max(1000, windowMs - (currentTime - bucket.windowStart));
  const retryAfterSeconds = Math.ceil(resetMs / 1000);

  if (bucket.tokens >= maxTokens) {
    return {
      allowed: false,
      reason: 'token_limit_exceeded',
      remainingRequests: Math.max(0, maxRequests - bucket.requests),
      remainingTokens: 0,
      retryAfterSeconds,
    };
  }

  if (bucket.requests >= maxRequests) {
    return {
      allowed: false,
      reason: 'request_limit_exceeded',
      remainingRequests: 0,
      remainingTokens: Math.max(0, maxTokens - bucket.tokens),
      retryAfterSeconds,
    };
  }

  bucket.requests += 1;

  return {
    allowed: true,
    remainingRequests: Math.max(0, maxRequests - bucket.requests),
    remainingTokens: Math.max(0, maxTokens - bucket.tokens),
    retryAfterSeconds: 0,
  };
}

export function recordTokenUsage(
  userId: string,
  tokens: number,
  config: RateLimitConfig = {}
): void {
  if (tokens <= 0) return;
  const windowMs = config.windowMs ?? DEFAULT_WINDOW_MS;
  const currentTime = (config.now ?? Date.now)();
  const bucket = getOrResetBucket(userId, windowMs, currentTime);
  bucket.tokens += tokens;
}
