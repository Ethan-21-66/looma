import { auth } from '@clerk/nextjs/server';
import type { NextResponse } from 'next/server';
import {
  getOrCreateRequestId,
  jsonErrorResponse,
} from '@/lib/api/errors';
import {
  acquireStreamSlot,
  buildRateLimitKey,
  checkRateLimitAsync,
  extractClientIp,
  getRateLimitConfigForBucket,
  type RateLimitBucket,
} from '@/lib/security/rate-limit';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function parseOriginHost(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).host.toLowerCase();
  } catch {
    return null;
  }
}

function getAllowedOriginHosts(req: Request): Set<string> {
  const hosts = new Set<string>();

  const reqHost = parseOriginHost(req.url);
  if (reqHost) hosts.add(reqHost);

  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedHost) hosts.add(forwardedHost);

  const hostHeader = req.headers.get('host')?.trim().toLowerCase();
  if (hostHeader) hosts.add(hostHeader);

  const appUrlHost = parseOriginHost(process.env.NEXT_PUBLIC_APP_URL);
  if (appUrlHost) hosts.add(appUrlHost);

  const vercelUrl = process.env.VERCEL_URL?.trim().toLowerCase();
  if (vercelUrl) {
    hosts.add(vercelUrl.replace(/^https?:\/\//, ''));
  }

  return hosts;
}

/**
 * Validates `Origin` / `Referer` on browser-initiated mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`).
 * Non-browser callers (tests / CLI / webhooks without `Origin` or `Referer`) still pass Clerk or Svix verification.
 */
export function validateRequestOrigin(
  req: Request,
  requestId: string
): NextResponse | null {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    return null;
  }

  const originHeader = req.headers.get('origin');
  const refererHeader = req.headers.get('referer');

  // If neither header is present, non-browser API / server-side test caller
  if (!originHeader && !refererHeader) {
    return null;
  }

  const allowedHosts = getAllowedOriginHosts(req);
  const candidateHost = parseOriginHost(originHeader) ?? parseOriginHost(refererHeader);

  if (!candidateHost || !allowedHosts.has(candidateHost)) {
    return jsonErrorResponse({
      code: 'FORBIDDEN',
      message: 'Cross-origin mutating request rejected.',
      retryable: false,
      status: 403,
      requestId,
    });
  }

  return null;
}

export interface ApiContextSuccess {
  ok: true;
  userId: string;
  ip: string;
  requestId: string;
  streamLeaseId?: string;
}

export interface ApiContextFailure {
  ok: false;
  response: NextResponse;
}

export type ApiContextResult = ApiContextSuccess | ApiContextFailure;

export interface RequireApiContextOptions {
  bucket?: RateLimitBucket;
  validateOrigin?: boolean;
  acquireStreamSlot?: boolean;
  maxRequestsOverride?: number;
}

/**
 * Zero-trust guard used by protected route handlers:
 * 1. Resolves / creates `x-request-id`.
 * 2. Verifies Clerk session server-side (`auth()`).
 * 3. Validates `Origin`/`Referer` on mutating HTTP methods.
 * 4. Enforces `userId` + IP scoped rate-limit budget (returning `429` + `Retry-After`).
 * 5. Optionally acquires a per-user concurrent stream slot (max 2 active streams).
 */
export async function requireApiContext(
  req?: Request,
  options: RequireApiContextOptions = {}
): Promise<ApiContextResult> {
  const requestId = getOrCreateRequestId(req);
  const { userId } = await auth();

  if (!userId) {
    return {
      ok: false,
      response: jsonErrorResponse({
        code: 'AUTH_REQUIRED',
        message: 'Unauthorized',
        retryable: false,
        status: 401,
        requestId,
      }),
    };
  }

  if (req && options.validateOrigin !== false) {
    const originErr = validateRequestOrigin(req, requestId);
    if (originErr) {
      return { ok: false, response: originErr };
    }
  }

  const ip = extractClientIp(req);

  if (options.bucket) {
    const baseCfg = getRateLimitConfigForBucket(options.bucket);
    const rl = await checkRateLimitAsync(
      buildRateLimitKey({ userId, ip, bucket: options.bucket }),
      options.maxRequestsOverride
        ? { ...baseCfg, maxRequestsPerWindow: options.maxRequestsOverride }
        : baseCfg
    );

    if (!rl.allowed) {
      return {
        ok: false,
        response: jsonErrorResponse(
          {
            code: 'RATE_LIMITED',
            message:
              rl.reason === 'token_limit_exceeded'
                ? 'Token rate limit exceeded. Please wait before retrying.'
                : 'Rate limit exceeded. Please wait before retrying.',
            retryable: true,
            status: 429,
            requestId,
          },
          { 'Retry-After': String(rl.retryAfterSeconds) }
        ),
      };
    }
  }

  let streamLeaseId: string | undefined;
  if (options.acquireStreamSlot) {
    const slot = await acquireStreamSlot(userId);
    if (!slot.allowed) {
      return {
        ok: false,
        response: jsonErrorResponse(
          {
            code: 'RATE_LIMITED',
            message: `Maximum concurrent streams reached (${slot.limit}). Please wait for an active response to finish.`,
            retryable: true,
            status: 429,
            requestId,
          },
          { 'Retry-After': String(slot.retryAfterSeconds) }
        ),
      };
    }
    streamLeaseId = slot.leaseId;
  }

  return {
    ok: true,
    userId,
    ip,
    requestId,
    streamLeaseId,
  };
}
