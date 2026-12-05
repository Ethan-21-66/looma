import { scrubSensitiveString } from '@/lib/security/sentry-scrub';

export type LogLevel = 'info' | 'warn' | 'error';

export interface StructuredLogContext {
  requestId?: string;
  userId?: string;
  route?: string;
  provider?: string;
  model?: string;
  privacyMode?: boolean;
  [key: string]: unknown;
}

const REDACTED_TEXT_KEYS = new Set([
  'prompt',
  'content',
  'response',
  'messages',
  'systemprompt',
  'threadsystemprompt',
  'text',
  'delta',
  'enhancedprompt',
]);

const ALWAYS_REDACTED_KEYS = new Set([
  'apikey',
  'api_key',
  'rawapikey',
  'authorization',
  'cookie',
  'encrypted_key',
  'encryptedkey',
  'secret',
  'password',
  'token',
  'accesstoken',
  'access_token',
]);

function sanitizeLogValue(
  value: unknown,
  privacyMode: boolean,
  depth = 0
): unknown {
  if (depth > 5 || value == null) return value;
  if (typeof value === 'string') {
    return scrubSensitiveString(value);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeLogValue(item, privacyMode, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const lowerKey = k.toLowerCase();
      if (ALWAYS_REDACTED_KEYS.has(lowerKey)) {
        out[k] = '[REDACTED]';
      } else if (privacyMode && REDACTED_TEXT_KEYS.has(lowerKey)) {
        out[k] = '[REDACTED_PRIVACY_MODE]';
      } else {
        out[k] = sanitizeLogValue(v, privacyMode, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function emitStructuredLog(
  level: LogLevel,
  event: string,
  context: StructuredLogContext = {}
): void {
  const privacyMode = Boolean(context.privacyMode);
  const sanitized = sanitizeLogValue(context, privacyMode) as Record<string, unknown>;
  const record = {
    ts: new Date().toISOString(),
    level,
    event,
    ...sanitized,
  };

  const serialized = JSON.stringify(record);
  if (level === 'error') {
    console.error(serialized);
  } else if (level === 'warn') {
    console.warn(serialized);
  } else if (process.env.NODE_ENV !== 'test') {
    console.info(serialized);
  }
}

export const logger = {
  info: (event: string, context?: StructuredLogContext) =>
    emitStructuredLog('info', event, context),
  warn: (event: string, context?: StructuredLogContext) =>
    emitStructuredLog('warn', event, context),
  error: (event: string, context?: StructuredLogContext) =>
    emitStructuredLog('error', event, context),
};
