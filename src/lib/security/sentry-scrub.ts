import type { ErrorEvent } from '@sentry/nextjs';
import { isPlaceholderValue } from '@/lib/env';

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-clerk-auth-token',
  'x-api-key',
  'x-goog-api-key',
  'svix-signature',
  'svix-id',
  'svix-timestamp',
  'x-supabase-auth',
]);

const SENSITIVE_FIELD_KEYS = new Set([
  'apikey',
  'api_key',
  'encrypted_key',
  'encryptedkey',
  'secret',
  'password',
  'token',
  'accesstoken',
  'access_token',
  'clerk_secret_key',
  'supabase_service_role_key',
  'byok_encryption_secret',
]);

export function resolveSentryDsn(options: { serverSide?: boolean } = {}): string | null {
  const isServer = options.serverSide ?? typeof window === 'undefined';
  const serverDsn = isServer ? process.env.SENTRY_DSN?.trim() : undefined;
  const publicDsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  const candidate =
    serverDsn && !isPlaceholderValue(serverDsn) ? serverDsn : publicDsn;
  const trimmed = (candidate ?? '').trim();
  if (
    !trimmed ||
    isPlaceholderValue(trimmed) ||
    trimmed.includes('...@sentry.io/...')
  ) {
    return null;
  }
  return trimmed.startsWith('https://') || trimmed.startsWith('http://')
    ? trimmed
    : null;
}

export function scrubSensitiveString(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:api_?key|key|token)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(x-api-key|x-goog-api-key)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[REDACTED_JWT]')
    .replace(/sk-ant-[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]')
    .replace(/sk-or-[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]')
    .replace(/sk-[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/AIza[0-9A-Za-z_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/tvly-[0-9A-Za-z_-]{8,}/g, '[REDACTED_KEY]')
    .replace(/gsk_[0-9A-Za-z_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/hf_[0-9A-Za-z_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/whsec_[0-9A-Za-z+/=_-]{8,}/g, '[REDACTED_SECRET]');
}

function scrubUnknown(value: unknown, depth = 0): unknown {
  if (depth > 6 || value == null) return value;
  if (typeof value === 'string') return scrubSensitiveString(value);
  if (Array.isArray(value)) {
    return value.map((item) => scrubUnknown(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_FIELD_KEYS.has(key.toLowerCase())) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = scrubUnknown(val, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function scrubSentryEvent(event: ErrorEvent): ErrorEvent {
  if (event.message) {
    event.message = scrubSensitiveString(event.message);
  }

  if (event.exception?.values) {
    event.exception.values = event.exception.values.map((ex) => ({
      ...ex,
      value: ex.value ? scrubSensitiveString(ex.value) : ex.value,
    }));
  }

  if (event.request) {
    if (event.request.headers) {
      const cleanedHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(event.request.headers)) {
        cleanedHeaders[k] = SENSITIVE_HEADER_KEYS.has(k.toLowerCase())
          ? '[REDACTED]'
          : scrubSensitiveString(String(v));
      }
      event.request.headers = cleanedHeaders;
    }

    if (event.request.cookies) {
      event.request.cookies = {};
    }

    if (event.request.data !== undefined) {
      event.request.data = scrubUnknown(event.request.data);
    }
  }

  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((crumb) => ({
      ...crumb,
      message: crumb.message ? scrubSensitiveString(crumb.message) : crumb.message,
      data: crumb.data
        ? (scrubUnknown(crumb.data) as Record<string, unknown>)
        : crumb.data,
    }));
  }

  if (event.extra) {
    event.extra = scrubUnknown(event.extra) as Record<string, unknown>;
  }

  if (event.user) {
    event.user = {
      id: event.user.id,
    };
  }

  return event;
}
