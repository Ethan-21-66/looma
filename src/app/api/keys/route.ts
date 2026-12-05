import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import { ApiKeyProviderSchema, SaveKeySchema } from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import {
  deleteUserApiKey,
  listUserApiKeySummaries,
  upsertUserApiKey,
} from '@/lib/db/queries';

function validateProviderKeyPrefix(provider: string, apiKey: string): boolean {
  if (apiKey.endsWith('...')) return false;
  switch (provider) {
    case 'gemini':
      return apiKey.startsWith('AIza') || apiKey.length >= 20;
    case 'openai':
      return apiKey.startsWith('sk-') || apiKey.length >= 20;
    case 'anthropic':
      return apiKey.startsWith('sk-ant-') || apiKey.length >= 20;
    case 'openrouter':
      return apiKey.startsWith('sk-or-') || apiKey.length >= 20;
    case 'tavily':
      return apiKey.startsWith('tvly-') || apiKey.length >= 16;
    case 'kling':
      return apiKey.length >= 12;
    default:
      return true;
  }
}

export async function GET(req?: Request) {
  const ctx = await requireApiContext(req, { bucket: 'keys' });
  if (!ctx.ok) {
    return ctx.response;
  }

  const keys = await listUserApiKeySummaries(ctx.userId);
  return withRequestIdHeader(
    NextResponse.json({ ok: true, keys }),
    ctx.requestId
  );
}

export async function POST(req: Request) {
  const [ctx, rawJsonResult] = await Promise.all([
    requireApiContext(req, { bucket: 'keys' }),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);

  if (!ctx.ok) {
    return ctx.response;
  }

  if (!rawJsonResult.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid BYOK key payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsed = SaveKeySchema.safeParse(rawJsonResult.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid BYOK key payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const body = parsed.data;

  if (!validateProviderKeyPrefix(body.provider, body.apiKey)) {
    return jsonErrorResponse({
      code: 'KEY_INVALID',
      provider: body.provider,
      message: `Key format appears invalid for ${body.provider}.`,
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  try {
    const summary = await upsertUserApiKey({
      userId: ctx.userId,
      provider: body.provider,
      rawKey: body.apiKey,
    });
    return withRequestIdHeader(
      NextResponse.json({ ok: true, key: summary }, { status: 201 }),
      ctx.requestId
    );
  } catch (err) {
    return jsonErrorResponse({
      code: 'UPSTREAM_5XX',
      message: err instanceof Error ? err.message : 'Failed to encrypt API key',
      retryable: false,
      status: 500,
      requestId: ctx.requestId,
    });
  }
}

export async function DELETE(req: Request) {
  const ctx = await requireApiContext(req, { bucket: 'keys' });
  if (!ctx.ok) {
    return ctx.response;
  }

  const url = new URL(req.url);
  const providerRaw = url.searchParams.get('provider');
  const parsed = ApiKeyProviderSchema.safeParse(providerRaw);

  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid provider',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  await deleteUserApiKey(ctx.userId, parsed.data);
  return withRequestIdHeader(
    NextResponse.json({ ok: true, provider: parsed.data }),
    ctx.requestId
  );
}
