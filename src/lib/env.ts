import { z } from 'zod';

export const PLACEHOLDER_MARKERS = [
  'your-project.supabase.co',
  'placeholder',
  'eyJ...',
  'local-mock',
  'replace_me',
  '[SENSITIVE]',
] as const;

export function isPlaceholderValue(value: string | undefined | null): boolean {
  if (!value || value.trim().length === 0) return true;
  const trimmed = value.trim();
  if (trimmed.endsWith('...') && trimmed.length <= 24) return true;
  const upper = trimmed.toUpperCase();
  return PLACEHOLDER_MARKERS.some(
    (marker) => trimmed.includes(marker) || upper === marker.toUpperCase()
  );
}

const optionalNonEmptyString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

export const clientEnvSchema = z.object({
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: optionalNonEmptyString,
  NEXT_PUBLIC_CLERK_SIGN_IN_URL: z.string().default('/sign-in'),
  NEXT_PUBLIC_CLERK_SIGN_UP_URL: z.string().default('/sign-up'),
  NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL: z.string().default('/workspace'),
  NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL: z.string().default('/workspace'),
  NEXT_PUBLIC_SUPABASE_URL: optionalNonEmptyString,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: optionalNonEmptyString,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optionalNonEmptyString,
  NEXT_PUBLIC_SENTRY_DSN: optionalNonEmptyString,
  NEXT_PUBLIC_APP_URL: optionalNonEmptyString,
});

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  VERCEL_ENV: optionalNonEmptyString,
  VERCEL_URL: optionalNonEmptyString,
  CLERK_SECRET_KEY: optionalNonEmptyString,
  CLERK_WEBHOOK_SIGNING_SECRET: optionalNonEmptyString,
  SUPABASE_SERVICE_ROLE_KEY: optionalNonEmptyString,
  SUPABASE_MOCK_MODE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  BYOK_ENCRYPTION_SECRET: optionalNonEmptyString,
  GEMINI_API_KEY: optionalNonEmptyString,
  GOOGLE_GENERATIVE_AI_API_KEY: optionalNonEmptyString,
  OPENAI_API_KEY: optionalNonEmptyString,
  ANTHROPIC_API_KEY: optionalNonEmptyString,
  OPENROUTER_API_KEY: optionalNonEmptyString,
  GROQ_API_KEY: optionalNonEmptyString,
  MISTRAL_API_KEY: optionalNonEmptyString,
  COHERE_API_KEY: optionalNonEmptyString,
  KLING_ACCESS_KEY: optionalNonEmptyString,
  KLING_SECRET_KEY: optionalNonEmptyString,
  KLING_WEBHOOK_SECRET: optionalNonEmptyString,
  CRON_SECRET: optionalNonEmptyString,
  TAVILY_API_KEY: optionalNonEmptyString,
  GOOGLE_DOCS_ACCESS_TOKEN: optionalNonEmptyString,
  VIRUSTOTAL_API_KEY: optionalNonEmptyString,
  UPSTASH_REDIS_REST_URL: optionalNonEmptyString,
  UPSTASH_REDIS_REST_TOKEN: optionalNonEmptyString,
  ARIZE_API_KEY: optionalNonEmptyString,
  ARIZE_SPACE_ID: optionalNonEmptyString,
  SPACE_ID: optionalNonEmptyString,
  ARIZE_OTLP_ENDPOINT: optionalNonEmptyString,
  SENTRY_DSN: optionalNonEmptyString,
  SENTRY_ORG: optionalNonEmptyString,
  SENTRY_PROJECT: optionalNonEmptyString,
  SENTRY_AUTH_TOKEN: optionalNonEmptyString,
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

export interface EnvValidationDiagnostic {
  ok: boolean;
  mockMode: boolean;
  missingRequired: string[];
  invalid: Array<{ key: string; reason: string }>;
  warnings: string[];
}

export function getClientEnv(): ClientEnv {
  return clientEnvSchema.parse({
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    NEXT_PUBLIC_CLERK_SIGN_IN_URL: process.env.NEXT_PUBLIC_CLERK_SIGN_IN_URL,
    NEXT_PUBLIC_CLERK_SIGN_UP_URL: process.env.NEXT_PUBLIC_CLERK_SIGN_UP_URL,
    NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL:
      process.env.NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL,
    NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL:
      process.env.NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  });
}

export function getServerEnv(): ServerEnv {
  if (
    typeof window !== 'undefined' &&
    process.env.VITEST !== 'true' &&
    process.env.NODE_ENV !== 'test'
  ) {
    throw new Error('getServerEnv() must never be imported or called in browser code.');
  }
  return serverEnvSchema.parse(process.env);
}

export function validateEnvDiagnostics(): EnvValidationDiagnostic {
  const client = getClientEnv();
  const server = getServerEnv();

  const url = client.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const anonKey =
    client.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    client.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    '';
  const serviceKey = server.SUPABASE_SERVICE_ROLE_KEY ?? '';

  const hasValidSupabaseUrl =
    !isPlaceholderValue(url) &&
    (url.startsWith('https://') || url.startsWith('http://'));
  const hasValidAnon = !isPlaceholderValue(anonKey);

  const isProd = server.NODE_ENV === 'production';
  const mockMode = isProd
    ? false
    : server.SUPABASE_MOCK_MODE || !hasValidSupabaseUrl || !hasValidAnon;

  const missingRequired: string[] = [];
  const invalid: Array<{ key: string; reason: string }> = [];
  const warnings: string[] = [];

  if (!mockMode) {
    if (!hasValidSupabaseUrl) {
      missingRequired.push('NEXT_PUBLIC_SUPABASE_URL');
    }
    if (!hasValidAnon) {
      missingRequired.push('NEXT_PUBLIC_SUPABASE_ANON_KEY');
    }
    if (isPlaceholderValue(serviceKey)) {
      missingRequired.push('SUPABASE_SERVICE_ROLE_KEY');
    }
    if (isPlaceholderValue(client.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)) {
      missingRequired.push('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY');
    }
    if (isPlaceholderValue(server.CLERK_SECRET_KEY)) {
      missingRequired.push('CLERK_SECRET_KEY');
    }
  }

  const byokSecret =
    server.BYOK_ENCRYPTION_SECRET && !isPlaceholderValue(server.BYOK_ENCRYPTION_SECRET)
      ? server.BYOK_ENCRYPTION_SECRET
      : undefined;

  if (byokSecret) {
    const validHex = /^[0-9a-fA-F]{64}$/.test(byokSecret);
    const validLen = byokSecret.length >= 32;
    if (!validHex && !validLen) {
      invalid.push({
        key: 'BYOK_ENCRYPTION_SECRET',
        reason: 'Must be a 64-char hex string or at least 32 characters.',
      });
    }
  } else if (!mockMode) {
    missingRequired.push('BYOK_ENCRYPTION_SECRET');
  }

  const upstashUrl =
    server.UPSTASH_REDIS_REST_URL && !isPlaceholderValue(server.UPSTASH_REDIS_REST_URL)
      ? server.UPSTASH_REDIS_REST_URL
      : undefined;
  const upstashToken =
    server.UPSTASH_REDIS_REST_TOKEN && !isPlaceholderValue(server.UPSTASH_REDIS_REST_TOKEN)
      ? server.UPSTASH_REDIS_REST_TOKEN
      : undefined;

  if (upstashUrl && !upstashUrl.startsWith('https://')) {
    invalid.push({
      key: 'UPSTASH_REDIS_REST_URL',
      reason: 'Must start with https://',
    });
  }
  if ((upstashUrl && !upstashToken) || (!upstashUrl && upstashToken)) {
    warnings.push(
      'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must both be set; falling back to in-memory rate limiter.'
    );
  }

  const placeholderKeysPresent = [
    ['CLERK_WEBHOOK_SIGNING_SECRET', server.CLERK_WEBHOOK_SIGNING_SECRET],
    ['GEMINI_API_KEY', server.GEMINI_API_KEY],
    ['OPENAI_API_KEY', server.OPENAI_API_KEY],
    ['ANTHROPIC_API_KEY', server.ANTHROPIC_API_KEY],
    ['OPENROUTER_API_KEY', server.OPENROUTER_API_KEY],
    ['GROQ_API_KEY', server.GROQ_API_KEY],
    ['MISTRAL_API_KEY', server.MISTRAL_API_KEY],
    ['COHERE_API_KEY', server.COHERE_API_KEY],
    ['KLING_ACCESS_KEY', server.KLING_ACCESS_KEY],
    ['KLING_SECRET_KEY', server.KLING_SECRET_KEY],
    ['TAVILY_API_KEY', server.TAVILY_API_KEY],
    ['VIRUSTOTAL_API_KEY', server.VIRUSTOTAL_API_KEY],
    ['UPSTASH_REDIS_REST_URL', server.UPSTASH_REDIS_REST_URL],
    ['UPSTASH_REDIS_REST_TOKEN', server.UPSTASH_REDIS_REST_TOKEN],
    ['ARIZE_API_KEY', server.ARIZE_API_KEY],
    ['ARIZE_SPACE_ID', server.ARIZE_SPACE_ID ?? server.SPACE_ID],
  ]
    .filter(([, value]) => typeof value === 'string' && isPlaceholderValue(value))
    .map(([key]) => key);

  if (placeholderKeysPresent.length > 0) {
    warnings.push(
      `Placeholder/unreplaced [SENSITIVE] env values ignored as unset: ${placeholderKeysPresent.join(', ')}`
    );
  }

  if (mockMode) {
    warnings.push(
      'Supabase is running in local mock fallback mode (SUPABASE_MOCK_MODE=true or placeholder URL/key).'
    );
  }

  return {
    ok: missingRequired.length === 0 && invalid.length === 0,
    mockMode,
    missingRequired,
    invalid,
    warnings,
  };
}

export interface ResolvedArizeEnv {
  apiKey: string;
  spaceId: string;
  endpoint: string;
}

/**
 * Resolves Arize AX credentials server-side, supporting both `ARIZE_SPACE_ID`
 * and the `SPACE_ID` alias while rejecting placeholder/[SENSITIVE] values.
 */
export function resolveArizeEnv(): ResolvedArizeEnv | null {
  const server = getServerEnv();
  const apiKey = server.ARIZE_API_KEY;
  const spaceId = server.ARIZE_SPACE_ID ?? server.SPACE_ID;
  if (isPlaceholderValue(apiKey) || isPlaceholderValue(spaceId)) {
    return null;
  }
  return {
    apiKey: apiKey!,
    spaceId: spaceId!,
    endpoint:
      server.ARIZE_OTLP_ENDPOINT && !isPlaceholderValue(server.ARIZE_OTLP_ENDPOINT)
        ? server.ARIZE_OTLP_ENDPOINT
        : 'https://otlp.arize.com/v1/traces',
  };
}

let bootChecked = false;

/**
 * Fail-fast environment assertion for production runtime entrypoints.
 * Throws a readable diagnostic listing every missing or malformed variable
 * without echoing secret values.
 */
export function assertProductionEnv(): void {
  if (bootChecked) return;
  const diag = validateEnvDiagnostics();
  if (!diag.ok && process.env.NODE_ENV === 'production') {
    const parts: string[] = [];
    if (diag.missingRequired.length > 0) {
      parts.push(`Missing required env vars: ${diag.missingRequired.join(', ')}`);
    }
    if (diag.invalid.length > 0) {
      parts.push(
        `Invalid env vars: ${diag.invalid.map((i) => `${i.key} (${i.reason})`).join('; ')}`
      );
    }
    throw new Error(`[Looma Boot Env Error] ${parts.join(' | ')}`);
  }
  bootChecked = true;
}

export function resetEnvValidationForTests(): void {
  bootChecked = false;
}
