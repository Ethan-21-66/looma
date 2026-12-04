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
  backend?: 'upstash-redis' | 'memory';
}

interface SlidingWindowEntry {
  requestTimestamps: number[];
  tokenEvents: Array<{ ts: number; tokens: number }>;
}

const DEFAULT_MAX_REQUESTS = 30;
const DEFAULT_MAX_TOKENS = 200_000;
const DEFAULT_WINDOW_MS = 60_000;
const MAX_BUCKETS = 5_000;

const slidingStore = new Map<string, SlidingWindowEntry>();
let fallbackLogged = false;

export function getRateLimitBackend(): 'upstash-redis' | 'memory' {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return url && token ? 'upstash-redis' : 'memory';
}

export function resetRateLimiterForTests(): void {
  slidingStore.clear();
  fallbackLogged = false;
}

function getPrunedEntry(
  key: string,
  windowMs: number,
  currentTime: number
): SlidingWindowEntry {
  const cutoff = currentTime - windowMs;
  let entry = slidingStore.get(key);
  if (!entry) {
    if (slidingStore.size >= MAX_BUCKETS) {
      const oldestKey = slidingStore.keys().next().value;
      if (oldestKey) slidingStore.delete(oldestKey);
    }
    entry = { requestTimestamps: [], tokenEvents: [] };
    slidingStore.set(key, entry);
  }

  // Prune expired sliding-window entries
  while (
    entry.requestTimestamps.length > 0 &&
    entry.requestTimestamps[0] <= cutoff
  ) {
    entry.requestTimestamps.shift();
  }
  while (entry.tokenEvents.length > 0 && entry.tokenEvents[0].ts <= cutoff) {
    entry.tokenEvents.shift();
  }

  return entry;
}

function sumTokens(entry: SlidingWindowEntry): number {
  let total = 0;
  for (const ev of entry.tokenEvents) {
    total += ev.tokens;
  }
  return total;
}

/**
 * Synchronous in-memory sliding-window check (used in unit tests & synchronous paths).
 */
export function checkRateLimit(
  userId: string,
  config: RateLimitConfig = {}
): RateLimitResult {
  const maxRequests = config.maxRequestsPerWindow ?? DEFAULT_MAX_REQUESTS;
  const maxTokens = config.maxTokensPerWindow ?? DEFAULT_MAX_TOKENS;
  const windowMs = config.windowMs ?? DEFAULT_WINDOW_MS;
  const currentTime = (config.now ?? Date.now)();

  const entry = getPrunedEntry(userId, windowMs, currentTime);
  const usedTokens = sumTokens(entry);

  if (usedTokens >= maxTokens) {
    const oldestTokenTs = entry.tokenEvents[0]?.ts ?? currentTime;
    const resetMs = Math.max(1000, oldestTokenTs + windowMs - currentTime);
    return {
      allowed: false,
      reason: 'token_limit_exceeded',
      remainingRequests: Math.max(0, maxRequests - entry.requestTimestamps.length),
      remainingTokens: 0,
      retryAfterSeconds: Math.ceil(resetMs / 1000),
      backend: 'memory',
    };
  }

  if (entry.requestTimestamps.length >= maxRequests) {
    const oldestReqTs = entry.requestTimestamps[0] ?? currentTime;
    const resetMs = Math.max(1000, oldestReqTs + windowMs - currentTime);
    return {
      allowed: false,
      reason: 'request_limit_exceeded',
      remainingRequests: 0,
      remainingTokens: Math.max(0, maxTokens - usedTokens),
      retryAfterSeconds: Math.ceil(resetMs / 1000),
      backend: 'memory',
    };
  }

  entry.requestTimestamps.push(currentTime);

  return {
    allowed: true,
    remainingRequests: Math.max(0, maxRequests - entry.requestTimestamps.length),
    remainingTokens: Math.max(0, maxTokens - usedTokens),
    retryAfterSeconds: 0,
    backend: 'memory',
  };
}

/**
 * Distributed Upstash Redis sliding-window rate limiter when configured,
 * falling back cleanly to bounded in-memory sliding-window buckets.
 */
export async function checkRateLimitAsync(
  key: string,
  config: RateLimitConfig = {}
): Promise<RateLimitResult> {
  const backend = getRateLimitBackend();
  const maxRequests = config.maxRequestsPerWindow ?? DEFAULT_MAX_REQUESTS;
  const maxTokens = config.maxTokensPerWindow ?? DEFAULT_MAX_TOKENS;
  const windowMs = config.windowMs ?? DEFAULT_WINDOW_MS;
  const currentTime = (config.now ?? Date.now)();

  if (backend === 'memory') {
    if (!fallbackLogged && process.env.NODE_ENV === 'production') {
      fallbackLogged = true;
      console.warn(
        '[rate-limit] UPSTASH_REDIS_REST_URL not configured — using bounded in-memory sliding-window fallback.'
      );
    }
    return checkRateLimit(key, config);
  }

  const baseUrl = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
  const redisKey = `looma:rl:${key}`;
  const cutoff = currentTime - windowMs;
  const member = `${currentTime}:${Math.random().toString(36).slice(2, 10)}`;

  try {
    const res = await fetch(`${baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['ZREMRANGEBYSCORE', redisKey, 0, cutoff],
        ['ZCARD', redisKey],
        ['ZADD', redisKey, currentTime, member],
        ['PEXPIRE', redisKey, windowMs],
      ]),
      signal: AbortSignal.timeout(2500),
    });

    if (!res.ok) {
      return checkRateLimit(key, config);
    }

    const pipelineResults = (await res.json()) as Array<{
      result?: number;
      error?: string;
    }>;
    const countBefore = Number(pipelineResults[1]?.result ?? 0);

    if (countBefore >= maxRequests) {
      return {
        allowed: false,
        reason: 'request_limit_exceeded',
        remainingRequests: 0,
        remainingTokens: maxTokens,
        retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
        backend: 'upstash-redis',
      };
    }

    return {
      allowed: true,
      remainingRequests: Math.max(0, maxRequests - countBefore - 1),
      remainingTokens: maxTokens,
      retryAfterSeconds: 0,
      backend: 'upstash-redis',
    };
  } catch {
    return checkRateLimit(key, config);
  }
}

export function recordTokenUsage(
  userId: string,
  tokens: number,
  config: RateLimitConfig = {}
): void {
  if (tokens <= 0) return;
  const windowMs = config.windowMs ?? DEFAULT_WINDOW_MS;
  const currentTime = (config.now ?? Date.now)();
  const entry = getPrunedEntry(userId, windowMs, currentTime);
  entry.tokenEvents.push({ ts: currentTime, tokens });
}
