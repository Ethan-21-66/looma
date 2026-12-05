import { NextResponse } from 'next/server';
import { testProviderConnection } from '@/lib/ai/router';
import { requireApiContext } from '@/lib/api/auth-guard';
import { TestProviderSchema } from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import { validateProviderBaseUrlStrict } from '@/lib/security/url-guard';

export const maxDuration = 60;

export async function POST(req: Request) {
  const [ctx, rawJson] = await Promise.all([
    requireApiContext(req, { bucket: 'keys/test' }),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);

  if (!ctx.ok) {
    return ctx.response;
  }

  if (!rawJson.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid test request',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsed = TestProviderSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid test request',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const payload = parsed.data;

  let normalizedBaseUrl: string | undefined;
  if (payload.provider === 'custom') {
    const check = await validateProviderBaseUrlStrict(payload.customBaseUrl ?? '');
    if (!check.valid || !check.normalizedUrl) {
      return jsonErrorResponse({
        code: 'VALIDATION',
        message: check.error ?? 'Invalid custom base URL',
        retryable: false,
        status: 400,
        requestId: ctx.requestId,
      });
    }
    normalizedBaseUrl = check.normalizedUrl;
  }

  const result = await testProviderConnection({
    userId: ctx.userId,
    provider: payload.provider,
    rawApiKey: payload.rawApiKey,
    customProviderId: payload.customProviderId,
    customBaseUrl: normalizedBaseUrl,
    customModelSlug: payload.customModelSlug,
  });

  return withRequestIdHeader(
    NextResponse.json(result, { status: 200 }),
    ctx.requestId
  );
}
