import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isUsableKey, resolveAvailableProviders } from '@/lib/ai/router';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  createCustomModel,
  createCustomProvider,
  deleteCustomModel,
  deleteCustomProvider,
  getDecryptedUserApiKey,
  listCustomProvidersWithModels,
} from '@/lib/db/queries';
import { validateProviderBaseUrl } from '@/lib/security/url-guard';

const CreateProviderSchema = z.object({
  kind: z.literal('provider'),
  name: z.string().min(1).max(60),
  baseUrl: z.string().min(1),
  apiKey: z
    .union([z.literal(''), z.string().trim().min(8).max(500)])
    .optional(),
  initialModelSlug: z.string().optional(),
  initialModelName: z.string().optional(),
  contextWindow: z.number().int().min(1024).max(4_000_000).optional(),
  supportsVision: z.boolean().optional(),
});

const CreateModelSchema = z.object({
  kind: z.literal('model'),
  providerId: z.string().min(1),
  modelSlug: z.string().min(1).max(160),
  displayName: z.string().min(1).max(80),
  contextWindow: z.number().int().min(1024).max(4_000_000).optional(),
  supportsVision: z.boolean().optional(),
});

const PostSchema = z.discriminatedUnion('kind', [
  CreateProviderSchema,
  CreateModelSchema,
]);

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';

  const [availableSet, customProviders, byokTavily, byokKling] =
    await Promise.all([
      resolveAvailableProviders(effectiveUserId),
      listCustomProvidersWithModels(effectiveUserId),
      getDecryptedUserApiKey(effectiveUserId, 'tavily'),
      getDecryptedUserApiKey(effectiveUserId, 'kling'),
    ]);

  const connectedProviders: string[] = Array.from(availableSet);
  if (isUsableKey(byokTavily ?? process.env.TAVILY_API_KEY)) {
    connectedProviders.push('tavily');
  }
  if (isUsableKey(byokKling ?? process.env.KLING_ACCESS_KEY)) {
    connectedProviders.push('kling');
  }
  if (customProviders.some((p) => p.models.length > 0)) {
    connectedProviders.push('custom');
  }

  return NextResponse.json({
    connectedProviders,
    customProviders,
    customModels: customProviders.flatMap((p) => p.models),
  });
}

export async function POST(req: Request) {
  const [{ userId }, rawJson] = await Promise.all([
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
  if (!rawJson.ok) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  let parsed: z.infer<typeof PostSchema>;
  try {
    parsed = PostSchema.parse(rawJson.data);
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid payload',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  if (parsed.kind === 'provider') {
    const check = validateProviderBaseUrl(parsed.baseUrl);
    if (!check.valid || !check.normalizedUrl) {
      return NextResponse.json(
        { error: check.error ?? 'Invalid Base URL' },
        { status: 400 }
      );
    }

    const provider = await createCustomProvider({
      userId: effectiveUserId,
      name: parsed.name,
      baseUrl: check.normalizedUrl,
      rawApiKey: parsed.apiKey,
    });

    if (parsed.initialModelSlug?.trim()) {
      const model = await createCustomModel({
        userId: effectiveUserId,
        providerId: provider.id,
        modelSlug: parsed.initialModelSlug.trim(),
        displayName:
          parsed.initialModelName?.trim() || parsed.initialModelSlug.trim(),
        contextWindow: parsed.contextWindow,
        supportsVision: parsed.supportsVision,
      });
      provider.models.push(model);
    }

    return NextResponse.json({ provider }, { status: 201 });
  }

  const model = await createCustomModel({
    userId: effectiveUserId,
    providerId: parsed.providerId,
    modelSlug: parsed.modelSlug,
    displayName: parsed.displayName,
    contextWindow: parsed.contextWindow,
    supportsVision: parsed.supportsVision,
  });

  return NextResponse.json({ model }, { status: 201 });
}

export async function DELETE(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';

  const url = new URL(req.url);
  const providerId = url.searchParams.get('providerId');
  const modelId = url.searchParams.get('modelId');

  if (providerId) {
    await deleteCustomProvider(effectiveUserId, providerId);
    return NextResponse.json({ deleted: true });
  }

  if (modelId) {
    await deleteCustomModel(effectiveUserId, modelId);
    return NextResponse.json({ deleted: true });
  }

  return NextResponse.json(
    { error: 'providerId or modelId query param is required.' },
    { status: 400 }
  );
}
