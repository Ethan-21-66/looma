import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  deleteUserApiKey,
  listUserApiKeySummaries,
  upsertUserApiKey,
} from '@/lib/db/queries';
import { checkRateLimitAsync } from '@/lib/security/rate-limit';

const ProviderEnum = z.enum([
  'gemini',
  'openrouter',
  'openai',
  'anthropic',
  'kling',
  'tavily',
]);

const SaveKeySchema = z.object({
  provider: ProviderEnum,
  apiKey: z.string().trim().min(8, 'API key is too short').max(500),
});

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

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const limit = await checkRateLimitAsync(`${effectiveUserId}:keys`, {
    maxRequestsPerWindow: 30,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many API key updates. Please wait briefly.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      }
    );
  }

  const keys = await listUserApiKeySummaries(userId ?? 'local-dev-user');
  return NextResponse.json({ ok: true, keys });
}

export async function POST(req: Request) {
  const [{ userId }, rawJsonResult] = await Promise.all([
    auth(),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);

  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const limit = await checkRateLimitAsync(`${effectiveUserId}:keys`, {
    maxRequestsPerWindow: 30,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many API key updates. Please wait briefly.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      }
    );
  }

  if (!rawJsonResult.ok) {
    return NextResponse.json(
      { error: 'Invalid BYOK key payload', details: 'Invalid JSON body' },
      { status: 400 }
    );
  }

  let body;
  try {
    body = SaveKeySchema.parse(rawJsonResult.data);
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid BYOK key payload',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  if (!validateProviderKeyPrefix(body.provider, body.apiKey)) {
    return NextResponse.json(
      { error: `Key format appears invalid for ${body.provider}.` },
      { status: 400 }
    );
  }

  try {
    const summary = await upsertUserApiKey({
      userId: userId ?? 'local-dev-user',
      provider: body.provider,
      rawKey: body.apiKey,
    });
    return NextResponse.json({ ok: true, key: summary }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Failed to encrypt API key',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const limit = await checkRateLimitAsync(`${effectiveUserId}:keys`, {
    maxRequestsPerWindow: 30,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many API key updates. Please wait briefly.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      }
    );
  }

  const url = new URL(req.url);
  const providerRaw = url.searchParams.get('provider');
  const parsed = ProviderEnum.safeParse(providerRaw);

  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid provider' }, { status: 400 });
  }

  await deleteUserApiKey(userId ?? 'local-dev-user', parsed.data);
  return NextResponse.json({ ok: true, provider: parsed.data });
}
