import * as Sentry from '@sentry/nextjs';
import { NextResponse } from 'next/server';
import { toUserFriendlyError } from '@/lib/ai/error-classify';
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
  technicalDetails?: string;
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

const RAW_TECHNICAL_RE =
  /[{}]|requestId|\bBYOK\b|\bJWT\b|\bSSE\b|\b(400|401|402|403|404|429|500|502|503|504)\b|UPSTREAM_5XX|code["']?:\s*\d+|\bat\s+\S+\s*\(/i;

function toCleanApiMessage(
  err: unknown,
  code: ApiErrorCode,
  provider?: string
): { message: string; technicalDetails?: string } {
  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Unexpected error';
  const scrubbedRaw = scrubSensitiveString(rawMsg).trim();
  const friendly = toUserFriendlyError(
    { code, message: scrubbedRaw },
    provider ? { providerName: provider } : undefined
  );
  const friendlySentence = `${friendly.title}. ${friendly.description}`;

  // If caller explicitly constructed a clean plain-English LoomaApiError (e.g., validation field message), preserve it
  if (
    err instanceof LoomaApiError &&
    scrubbedRaw.length > 0 &&
    !RAW_TECHNICAL_RE.test(scrubbedRaw)
  ) {
    return { message: scrubbedRaw };
  }

  return {
    message: friendlySentence,
    ...(scrubbedRaw && scrubbedRaw !== friendlySentence
      ? { technicalDetails: scrubbedRaw }
      : {}),
  };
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
    const resolvedProvider = err.provider ?? provider;
    const cleaned = toCleanApiMessage(err, err.code, resolvedProvider);
    return {
      code: err.code,
      message: cleaned.message,
      ...(cleaned.technicalDetails
        ? { technicalDetails: cleaned.technicalDetails }
        : {}),
      retryable: err.retryable,
      ...(resolvedProvider ? { provider: resolvedProvider } : {}),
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

  let code: ApiErrorCode;
  let status: number;

  if (
    err instanceof Error &&
    (err.name === 'MissingApiKeyError' ||
      err.name === 'MissingKlingKeyError' ||
      /no .*api key configured|missing[_ -]?api[_ -]?key/i.test(lower))
  ) {
    code = 'KEY_MISSING';
    status = 400;
  } else if (
    statusProp === 402 ||
    /\b1102\b|account balance not enough|insufficient[_ ]balance|insufficient_quota|quota[_ ]exceeded|billing|credit balance|out of credits|exceeded your current quota/i.test(
      lower
    )
  ) {
    code = 'QUOTA_EXCEEDED';
    status = 429;
  } else if (
    statusProp === 429 ||
    /\b429\b|rate[_ -]?limit|too many requests|resource_exhausted/i.test(lower)
  ) {
    code = 'RATE_LIMITED';
    status = 429;
  } else if (
    statusProp === 401 ||
    statusProp === 403 ||
    /\b(401|403)\b|invalid[_ -]?api[_ -]?key|incorrect api key|authentication_error|permission_denied|unauthorized/i.test(
      lower
    )
  ) {
    code = 'KEY_INVALID';
    status = 401;
  } else if (
    statusProp === 404 ||
    /\b404\b|\bnot_found\b|\b1203\b|discontinued|deprecated|model.*not found|does not exist/i.test(
      lower
    )
  ) {
    code = 'NOT_FOUND';
    status = 404;
  } else if (
    /context[_ -]?length|context[_ -]?too[_ -]?long|maximum context|max_tokens|prompt is too long|token limit/i.test(
      lower
    )
  ) {
    code = 'CONTEXT_TOO_LONG';
    status = 400;
  } else if (
    /content[_ -]?filter|safety|blocked by|policy violation|recitation|prohibited_content/i.test(
      lower
    )
  ) {
    code = 'CONTENT_FILTERED';
    status = 400;
  } else if (
    (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) ||
    /timeout|timed out|etimedout|aborted/i.test(lower)
  ) {
    code = 'TIMEOUT';
    status = 504;
  } else if (
    (typeof statusProp === 'number' && statusProp >= 500) ||
    /\b50[0234]\b|upstream|bad gateway|service unavailable|econnreset|econnrefused/i.test(
      lower
    )
  ) {
    code = 'UPSTREAM_5XX';
    status = 502;
  } else {
    code = options.fallbackCode ?? 'UPSTREAM_5XX';
    status = defaultStatusForCode(code);
  }

  const cleaned = toCleanApiMessage(safeMsg, code, provider);
  return {
    code,
    message: cleaned.message,
    ...(cleaned.technicalDetails
      ? { technicalDetails: cleaned.technicalDetails }
      : {}),
    retryable:
      code === 'UPSTREAM_5XX' || code === 'TIMEOUT' || code === 'RATE_LIMITED',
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
    Sentry.captureMessage(payload.technicalDetails ?? payload.message, {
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
