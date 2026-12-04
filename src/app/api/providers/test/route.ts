import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { testProviderConnection } from '@/lib/ai/router';
import { isSupabaseMockMode } from '@/lib/db/env';
import { checkRateLimitAsync } from '@/lib/security/rate-limit';
import { validateProviderBaseUrl } from '@/lib/security/url-guard';

const TestProviderSchema = z.object({
  provider: z.enum([
    'gemini',
    'anthropic',
    'openai',
    'openrouter',
    'tavily',
    'kling',
    'custom',
  ]),
  rawApiKey: z.string().optional(),
  customProviderId: z.string().optional(),
  customBaseUrl: z.string().optional(),
  customModelSlug: z.string().optional(),
});

export async function POST(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const limit = await checkRateLimitAsync(`${effectiveUserId}:provider-test`, {
    maxRequestsPerWindow: 20,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        status: 'rate_limited',
        latencyMs: 0,
        message: `Rate-Limited — retry in ${limit.retryAfterSeconds}s.`,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      }
    );
  }

  let payload: z.infer<typeof TestProviderSchema>;
  try {
    payload = TestProviderSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid test request',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  let normalizedBaseUrl: string | undefined;
  if (payload.provider === 'custom') {
    const check = validateProviderBaseUrl(payload.customBaseUrl ?? '');
    if (!check.valid || !check.normalizedUrl) {
      return NextResponse.json(
        {
          ok: false,
          latencyMs: 0,
          message: check.error ?? 'Invalid custom base URL',
        },
        { status: 400 }
      );
    }
    normalizedBaseUrl = check.normalizedUrl;
  }

  const result = await testProviderConnection({
    userId: effectiveUserId,
    provider: payload.provider,
    rawApiKey: payload.rawApiKey,
    customProviderId: payload.customProviderId,
    customBaseUrl: normalizedBaseUrl,
    customModelSlug: payload.customModelSlug,
  });

  return NextResponse.json(result, { status: 200 });
}
