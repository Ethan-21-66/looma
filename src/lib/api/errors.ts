import * as Sentry from '@sentry/nextjs';
import { NextResponse } from 'next/server';
import { resolveSentryDsn, scrubSensitiveString } from '@/lib/security/sentry-scrub';

export type ApiErrorCode =
  | 'AUTH_REQUIRED'
  | 'KEY_MISSING'
  | 'KEY_INVALID'
  | 'RATE_LIMITED'
  | 'QUOTA_EXCEEDED'
  | 'CONTENT_FILTERED'
  | 'TIMEOUT'
  | 'UPSTREAM_5XX'
  | 'CONTEXT_TOO_LONG'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'FORBIDDEN';

export interface ApiErrorPayload {
  code: ApiErrorCode;
  message: string;
  retryable: boolean;
  provider?: string;
  status: number;
  requestId: string;
}

export class LoomaApiError extends Error {
  readonly code: ApiErrorCode;
  readonly retryable: boolean;
  readonly provider?: string;
  readonly status: number;
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;

  constructor(params: {
    code: ApiErrorCode;
    message: string;
    retryable?: boolean;
    provider?: string;
    status?: number;
    requestId?: string;
    retryAfterSeconds?: number;
  }) {
    super(scrubSensitiveString(params.message));
    this.name = 'LoomaApiError';
    this.code = params.code;
    this.retryable =
      params.retryable ??
      (params.code === 'RATE_LIMITED' ||
        params.code === 'TIMEOUT' ||
        params.code === 'UPSTREAM_5XX');
    this.provider = params.provider;
    this.status = params.status ?? defaultStatusForCode(params.code);
    this.requestId = params.requestId;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

export function defaultStatusForCode(code: ApiErrorCode): number {
  switch (code) {
    case 'AUTH_REQUIRED':
      return 401;
    case 'FORBIDDEN':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'KEY_MISSING':
    case 'KEY_INVALID':
      return 400;
    case 'VALIDATION':
    case 'CONTEXT_TOO_LONG':
    case 'CONTENT_FILTERED':
      return 400;
    case 'RATE_LIMITED':
    case 'QUOTA_EXCEEDED':
      return 429;
    case 'TIMEOUT':
      return 504;
    case 'UPSTREAM_5XX':
      return 502;
    default:
      return 500;
  }
}

export function getOrCreateRequestId(req?: Request | null): string {
  const existing = req?.headers.get('x-request-id')?.trim();
  if (existing && /^[A-Za-z0-9._-]{8,64}$/.test(existing)) {
    return existing;
  }
  return crypto.randomUUID();
}

export function withRequestIdHeader<T extends Response>(
  res: T,
  requestId: string
): T {
  res.headers.set('x-request-id', requestId);
  return res;
}

export function normalizeProviderError(
  err: unknown,
  options: {
    provider?: string;
    requestId?: string;
    fallbackCode?: ApiErrorCode;
  } = {}
): ApiErrorPayload {
  const requestId = options.requestId ?? crypto.randomUUID();
  const provider = options.provider;

  if (err instanceof LoomaApiError) {
    return {
      code: err.code,
      message: scrubSensitiveString(err.message),
      retryable: err.retryable,
      ...(err.provider || provider ? { provider: err.provider ?? provider } : {}),
      status: err.status,
      requestId: err.requestId ?? requestId,
    };
  }

  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Unexpected error';
  const safeMsg = scrubSensitiveString(rawMsg);
  const lower = safeMsg.toLowerCase();

  const statusProp =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : undefined;

  if (
    err instanceof Error &&
    (err.name === 'MissingApiKeyError' ||
      err.name === 'MissingKlingKeyError' ||
      /no .*api key configured|missing[_ -]?api[_ -]?key/i.test(lower))
  ) {
    return {
      code: 'KEY_MISSING',
      message: safeMsg || 'No API key configured for this provider.',
      retryable: false,
      ...(provider ? { provider } : {}),
      status: 400,
      requestId,
    };
  }

  if (
    statusProp === 401 ||
    statusProp === 403 ||
    /\b(401|403)\b|invalid[_ -]?api[_ -]?key|incorrect api key|authentication_error|permission_denied|unauthorized/i.test(
      lower
    )
  ) {
    return {
      code: 'KEY_INVALID',
      message: safeMsg || 'Provider rejected API key.',
      retryable: false,
      ...(provider ? { provider } : {}),
      status: 401,
      requestId,
    };
  }

  if (
    statusProp === 402 ||
    /insufficient_quota|quota[_ ]exceeded|billing|credit balance|out of credits|exceeded your current quota/i.test(
      lower
    )
  ) {
    return {
      code: 'QUOTA_EXCEEDED',
      message: safeMsg || 'Provider quota or billing limit exceeded.',
      retryable: false,
      ...(provider ? { provider } : {}),
      status: 429,
      requestId,
    };
  }

  if (
    statusProp === 429 ||
    /\b429\b|rate[_ -]?limit|too many requests|resource_exhausted/i.test(lower)
  ) {
    return {
      code: 'RATE_LIMITED',
      message: safeMsg || 'Provider rate limit exceeded. Please retry shortly.',
      retryable: true,
      ...(provider ? { provider } : {}),
      status: 429,
      requestId,
    };
  }

  if (
    /context[_ -]?length|context[_ -]?too[_ -]?long|maximum context|max_tokens|prompt is too long|token limit/i.test(
      lower
    )
  ) {
    return {
      code: 'CONTEXT_TOO_LONG',
      message: safeMsg || 'Prompt exceeds model context window.',
      retryable: false,
      ...(provider ? { provider } : {}),
      status: 400,
      requestId,
    };
  }

  if (
    /content[_ -]?filter|safety|blocked by|policy violation|recitation|prohibited_content/i.test(
      lower
    )
  ) {
    return {
      code: 'CONTENT_FILTERED',
      message: safeMsg || 'Request or output was blocked by provider safety filters.',
      retryable: false,
      ...(provider ? { provider } : {}),
      status: 400,
      requestId,
    };
  }

  if (
    (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) ||
    /timeout|timed out|etimedout|aborted/i.test(lower)
  ) {
    return {
      code: 'TIMEOUT',
      message: safeMsg || 'Upstream request timed out.',
      retryable: true,
      ...(provider ? { provider } : {}),
      status: 504,
      requestId,
    };
  }

  if (
    (typeof statusProp === 'number' && statusProp >= 500) ||
    /\b50[0234]\b|upstream|bad gateway|service unavailable|econnreset|econnrefused/i.test(
      lower
    )
  ) {
    return {
      code: 'UPSTREAM_5XX',
      message: safeMsg || 'Upstream provider temporarily unavailable.',
      retryable: true,
      ...(provider ? { provider } : {}),
      status: 502,
      requestId,
    };
  }

  const code = options.fallbackCode ?? 'UPSTREAM_5XX';
  const status = defaultStatusForCode(code);
  return {
    code,
    message: safeMsg || 'Unexpected request failure.',
    retryable: code === 'UPSTREAM_5XX' || code === 'TIMEOUT' || code === 'RATE_LIMITED',
    ...(provider ? { provider } : {}),
    status,
    requestId,
  };
}

export function jsonErrorResponse(
  payload: ApiErrorPayload,
  extraHeaders?: Record<string, string>
): NextResponse {
  if (payload.status >= 500 && resolveSentryDsn()) {
    Sentry.captureMessage(payload.message, {
      level: 'error',
      tags: {
        code: payload.code,
        requestId: payload.requestId,
        ...(payload.provider ? { provider: payload.provider } : {}),
      },
    });
  }

  const res = NextResponse.json(
    {
      ...payload,
      error: payload.message,
    },
    {
      status: payload.status,
      headers: extraHeaders,
    }
  );
  res.headers.set('x-request-id', payload.requestId);
  return res;
}
