import { NextResponse } from 'next/server';
import { hasKlingServerCredentials } from '@/lib/ai/kling';
import { isUsableKey } from '@/lib/ai/router';
import { HealthResponseSchema } from '@/lib/api/contracts';
import { getOrCreateRequestId, withRequestIdHeader } from '@/lib/api/errors';
import { checkBackendHealth } from '@/lib/backend/client';
import { checkSupabaseHealth } from '@/lib/db/queries';
import { isPlaceholderValue, validateEnvDiagnostics } from '@/lib/env';
import { resolveSentryDsn } from '@/lib/security/sentry-scrub';

function getAuthHealthStatus(): {
  configured: boolean;
  mode: 'clerk-live' | 'clerk-dev' | 'unconfigured';
} {
  const publishable = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
  const secret = process.env.CLERK_SECRET_KEY ?? '';
  if (isPlaceholderValue(publishable) || isPlaceholderValue(secret)) {
    return { configured: false, mode: 'unconfigured' };
  }

  return {
    configured: true,
    mode: publishable.startsWith('pk_live_') ? 'clerk-live' : 'clerk-dev',
  };
}

export async function GET(req?: Request) {
  const requestId = getOrCreateRequestId(req);
  const startedAt = performance.now();

  const [dbResult, backendHealth] = await Promise.all([
    (async () => {
      const dbStart = performance.now();
      const result = await checkSupabaseHealth();
      return {
        health: result,
        latencyMs: Math.max(0, Math.round(performance.now() - dbStart)),
      };
    })(),
    checkBackendHealth({ requestId }),
  ]);
  const { health, latencyMs: dbLatencyMs } = dbResult;

  const envDiag = validateEnvDiagnostics();
  const auth = getAuthHealthStatus();
  const providers = {
    gemini: isUsableKey(process.env.GEMINI_API_KEY),
    anthropic: isUsableKey(process.env.ANTHROPIC_API_KEY),
    openai: isUsableKey(process.env.OPENAI_API_KEY),
    openrouter: isUsableKey(process.env.OPENROUTER_API_KEY),
    groq: isUsableKey(process.env.GROQ_API_KEY),
    mistral: isUsableKey(process.env.MISTRAL_API_KEY),
    cohere: isUsableKey(process.env.COHERE_API_KEY),
    kling: hasKlingServerCredentials(),
    tavily: isUsableKey(process.env.TAVILY_API_KEY),
    sentry: Boolean(resolveSentryDsn()),
  };

  const overallOk = health.ok && envDiag.ok;
  const totalLatencyMs = Math.max(0, Math.round(performance.now() - startedAt));
  const version =
    process.env.VERCEL_GIT_COMMIT_SHA?.trim().slice(0, 7) ||
    process.env.npm_package_version?.trim() ||
    '0.1.0';

  const payload = HealthResponseSchema.parse({
    ok: overallOk,
    version,
    status: overallOk ? health.status : 'degraded',
    database: health.database,
    mode: health.mode,
    message: health.message,
    timestamp: health.timestamp,
    latencyMs: totalLatencyMs,
    checks: {
      db: {
        ok: health.ok,
        mode:
          health.database === 'connected'
            ? 'live'
            : health.database === 'mocked'
              ? 'mocked'
              : 'error',
        latencyMs: dbLatencyMs,
        message: health.message,
      },
      env: {
        ok: envDiag.ok,
        mockMode: envDiag.mockMode,
        missingRequired: envDiag.missingRequired,
      },
      backend: backendHealth,
    },
    auth,
    providers,
  });

  const res = NextResponse.json(payload, {
    status: overallOk ? 200 : 503,
  });
  return withRequestIdHeader(res, requestId);
}
