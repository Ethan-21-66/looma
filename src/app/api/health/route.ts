import { NextResponse } from 'next/server';
import { isUsableKey } from '@/lib/ai/router';
import { checkSupabaseHealth } from '@/lib/db/queries';
import { resolveSentryDsn } from '@/lib/security/sentry-scrub';

function getAuthHealthStatus(): {
  configured: boolean;
  mode: 'clerk-live' | 'clerk-dev' | 'unconfigured';
} {
  const publishable = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
  const secret = process.env.CLERK_SECRET_KEY ?? '';
  if (
    !publishable ||
    !secret ||
    publishable.includes('...') ||
    secret.includes('...')
  ) {
    return { configured: false, mode: 'unconfigured' };
  }

  return {
    configured: true,
    mode: publishable.startsWith('pk_live_') ? 'clerk-live' : 'clerk-dev',
  };
}

export async function GET() {
  const health = await checkSupabaseHealth();
  const auth = getAuthHealthStatus();

  const providers = {
    gemini: isUsableKey(
      process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY
    ),
    anthropic: isUsableKey(process.env.ANTHROPIC_API_KEY),
    openai: isUsableKey(process.env.OPENAI_API_KEY),
    openrouter: isUsableKey(process.env.OPENROUTER_API_KEY),
    kling:
      isUsableKey(process.env.KLING_ACCESS_KEY) &&
      isUsableKey(process.env.KLING_SECRET_KEY),
    tavily: isUsableKey(process.env.TAVILY_API_KEY),
    sentry: Boolean(resolveSentryDsn()),
  };

  return NextResponse.json(
    {
      ...health,
      auth,
      providers,
    },
    { status: health.ok ? 200 : 503 }
  );
}
