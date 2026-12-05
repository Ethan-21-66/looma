import crypto from 'node:crypto';
import { isPlaceholderValue } from '@/lib/env';
import { logger } from '@/lib/telemetry/logger';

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

export type RateLimitBucket =
  | 'chat'
  | 'compare'
  | 'studio'
  | 'upload'
  | 'keys/test'
  | 'enhance'
  | 'keys'
  | 'search'
  | 'default';

export interface StreamSlotResult {
  allowed: boolean;
  activeCount: number;
  limit: number;
  leaseId?: string;
  retryAfterSeconds: number;
  backend: 'upstash-redis' | 'memory';
}

interface SlidingWindowEntry {
  requestTimestamps: number[];
  tokenEvents: Array<{ ts: number; tokens: number }>;
}

const DEFAULT_MAX_REQUESTS = 30;
const DEFAULT_MAX_TOKENS = 200_000;
const DEFAULT_WINDOW_MS = 60_000;
const MAX_BUCKETS = 5_000;
export const MAX_CONCURRENT_STREAMS = 2;
const STREAM_LEASE_TTL_MS = 180_000;

export const RATE_LIMIT_BUDGETS: Record<
  RateLimitBucket,
  { maxRequestsPerWindow: number; maxTokensPerWindow: number; windowMs: number }
> = {
  chat: { maxRequestsPerWindow: 30, maxTokensPerWindow: 250_000, windowMs: 60_000 },
  compare: { maxRequestsPerWindow: 12, maxTokensPerWindow: 400_000, windowMs: 60_000 },
  studio: { maxRequestsPerWindow: 10, maxTokensPerWindow: 100_000, windowMs: 60_000 },
  upload: { maxRequestsPerWindow: 20, maxTokensPerWindow: 100_000, windowMs: 60_000 },
  'keys/test': { maxRequestsPerWindow: 12, maxTokensPerWindow: 50_000, windowMs: 60_000 },
  enhance: { maxRequestsPerWindow: 25, maxTokensPerWindow: 100_000, windowMs: 60_000 },
  keys: { maxRequestsPerWindow: 30, maxTokensPerWindow: 50_000, windowMs: 60_000 },
  search: { maxRequestsPerWindow: 20, maxTokensPerWindow: 100_000, windowMs: 60_000 },
  default: { maxRequestsPerWindow: DEFAULT_MAX_REQUESTS, maxTokensPerWindow: DEFAULT_MAX_TOKENS, windowMs: DEFAULT_WINDOW_MS },
};

const slidingStore = new Map<string, SlidingWindowEntry>();
const activeStreamLeases = new Map<string, Map<string, number>>();
let fallbackLogged = false;

export function getRateLimitConfigForBucket(bucket: RateLimitBucket): RateLimitConfig {
  return RATE_LIMIT_BUDGETS[bucket] ?? RATE_LIMIT_BUDGETS.default;
}

export function extractClientIp(req?: Request | null): string {
  if (!req) return 'unknown';
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  return 'unknown';
}

export function buildRateLimitKey(params: {
  userId: string;
  ip?: string;
  bucket: RateLimitBucket;
}): string {
  const safeIp = (params.ip || 'unknown').replace(/[^a-zA-Z0-9.:_-]/g, '_');
  return `${params.userId}:${safeIp}:${params.bucket}`;
}

export function getRateLimitBackend(): 'upstash-redis' | 'memory' {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (isPlaceholderValue(url) || isPlaceholderValue(token)) {
    return 'memory';
  }
  return url!.startsWith('https://') ? 'upstash-redis' : 'memory';
}

export function resetRateLimiterForTests(): void {
  slidingStore.clear();
  activeStreamLeases.clear();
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

function warnMemoryFallbackOnce(): void {
  if (!fallbackLogged && process.env.NODE_ENV === 'production') {
    fallbackLogged = true;
    logger.warn('rate_limit.memory_fallback', {
      reason: 'UPSTASH_REDIS_REST_URL not configured — using bounded in-memory sliding-window fallback.',
    });
  }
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
    warnMemoryFallbackOnce();
    return checkRateLimit(key, config);
  }

  const baseUrl = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
  const redisKey = `looma:rl:${key}`;
  const cutoff = currentTime - windowMs;
  const member = `${currentTime}:${crypto.randomUUID().slice(0, 8)}`;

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

function pruneMemoryStreamLeases(userId: string, now: number): Map<string, number> {
  let userLeases = activeStreamLeases.get(userId);
  if (!userLeases) {
    userLeases = new Map();
    activeStreamLeases.set(userId, userLeases);
  }
  for (const [leaseId, expiresAt] of userLeases.entries()) {
    if (expiresAt <= now) {
      userLeases.delete(leaseId);
    }
  }
  return userLeases;
}

/**
 * Enforces the per-user concurrent active stream cap (default: max 2 active chat/compare streams).
 */
export async function acquireStreamSlot(
  userId: string,
  limit = MAX_CONCURRENT_STREAMS
): Promise<StreamSlotResult> {
  const now = Date.now();
  const leaseId = crypto.randomUUID();
  const backend = getRateLimitBackend();

  if (backend === 'upstash-redis') {
    const baseUrl = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/$/, '');
    const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
    const redisKey = `looma:streams:${userId}`;
    const expiryScore = now + STREAM_LEASE_TTL_MS;

    try {
      const res = await fetch(`${baseUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['ZREMRANGEBYSCORE', redisKey, 0, now],
          ['ZCARD', redisKey],
        ]),
        signal: AbortSignal.timeout(2500),
      });

      if (res.ok) {
        const parsed = (await res.json()) as Array<{ result?: number }>;
        const activeCount = Number(parsed[1]?.result ?? 0);
        if (activeCount >= limit) {
          return {
            allowed: false,
            activeCount,
            limit,
            retryAfterSeconds: 5,
            backend: 'upstash-redis',
          };
        }

        await fetch(`${baseUrl}/pipeline`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([
            ['ZADD', redisKey, expiryScore, leaseId],
            ['PEXPIRE', redisKey, STREAM_LEASE_TTL_MS],
          ]),
          signal: AbortSignal.timeout(2500),
        });

        return {
          allowed: true,
          activeCount: activeCount + 1,
          limit,
          leaseId,
          retryAfterSeconds: 0,
          backend: 'upstash-redis',
        };
      }
    } catch {
      // Fall through cleanly to memory stream slot tracking
    }
  }

  warnMemoryFallbackOnce();
  const userLeases = pruneMemoryStreamLeases(userId, now);
  if (userLeases.size >= limit) {
    return {
      allowed: false,
      activeCount: userLeases.size,
      limit,
      retryAfterSeconds: 5,
      backend: 'memory',
    };
  }

  userLeases.set(leaseId, now + STREAM_LEASE_TTL_MS);
  return {
    allowed: true,
    activeCount: userLeases.size,
    limit,
    leaseId,
    retryAfterSeconds: 0,
    backend: 'memory',
  };
}

export async function releaseStreamSlot(
  userId: string,
  leaseId?: string
): Promise<void> {
  if (!leaseId) return;

  const userLeases = activeStreamLeases.get(userId);
  if (userLeases) {
    userLeases.delete(leaseId);
    if (userLeases.size === 0) {
      activeStreamLeases.delete(userId);
    }
  }

  if (getRateLimitBackend() === 'upstash-redis') {
    const baseUrl = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/$/, '');
    const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
    const redisKey = `looma:streams:${userId}`;
    try {
      await fetch(`${baseUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([['ZREM', redisKey, leaseId]]),
        signal: AbortSignal.timeout(2000),
      });
    } catch {
      // Best-effort cleanup; TTL bounds stale entries
    }
  }
}
