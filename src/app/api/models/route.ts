import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasKlingServerCredentials } from '@/lib/ai/kling';
import { isUsableKey, resolveAvailableProviders } from '@/lib/ai/router';
import { requireApiContext } from '@/lib/api/auth-guard';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import {
  createCustomModel,
  createCustomProvider,
  deleteCustomModel,
  deleteCustomProvider,
  getDecryptedUserApiKey,
  listCustomProvidersWithModels,
} from '@/lib/db/queries';
import { validateProviderBaseUrlStrict } from '@/lib/security/url-guard';

const CreateProviderSchema = z.object({
  kind: z.literal('provider'),
  name: z.string().min(1).max(60),
  baseUrl: z.string().min(1).max(500),
  apiKey: z
    .union([z.literal(''), z.string().trim().min(8).max(500)])
    .optional(),
  initialModelSlug: z.string().max(160).optional(),
  initialModelName: z.string().max(80).optional(),
  contextWindow: z.number().int().min(1024).max(4_000_000).optional(),
  supportsVision: z.boolean().optional(),
});

const CreateModelSchema = z.object({
  kind: z.literal('model'),
  providerId: z.string().min(1).max(128),
  modelSlug: z.string().min(1).max(160),
  displayName: z.string().min(1).max(80),
  contextWindow: z.number().int().min(1024).max(4_000_000).optional(),
  supportsVision: z.boolean().optional(),
});

const PostSchema = z.discriminatedUnion('kind', [
  CreateProviderSchema,
  CreateModelSchema,
]);

export async function GET(req?: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }
  const effectiveUserId = ctx.userId;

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
  if (hasKlingServerCredentials(byokKling)) {
    connectedProviders.push('kling');
  }
  if (customProviders.some((p) => p.models.length > 0)) {
    connectedProviders.push('custom');
  }

  return withRequestIdHeader(
    NextResponse.json({
      connectedProviders,
      customProviders,
      customModels: customProviders.flatMap((p) => p.models),
    }),
    ctx.requestId
  );
}

export async function POST(req: Request) {
  const [ctx, rawJson] = await Promise.all([
    requireApiContext(req, { bucket: 'default' }),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);
  if (!ctx.ok) {
    return ctx.response;
  }
  const effectiveUserId = ctx.userId;
  if (!rawJson.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsedResult = PostSchema.safeParse(rawJson.data);
  if (!parsedResult.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const parsed = parsedResult.data;

  if (parsed.kind === 'provider') {
    const check = await validateProviderBaseUrlStrict(parsed.baseUrl);
    if (!check.valid || !check.normalizedUrl) {
      return jsonErrorResponse({
        code: 'VALIDATION',
        message: check.error ?? 'Invalid Base URL',
        retryable: false,
        status: 400,
        requestId: ctx.requestId,
      });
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

    return withRequestIdHeader(
      NextResponse.json({ provider }, { status: 201 }),
      ctx.requestId
    );
  }

  const model = await createCustomModel({
    userId: effectiveUserId,
    providerId: parsed.providerId,
    modelSlug: parsed.modelSlug,
    displayName: parsed.displayName,
    contextWindow: parsed.contextWindow,
    supportsVision: parsed.supportsVision,
  });

  return withRequestIdHeader(
    NextResponse.json({ model }, { status: 201 }),
    ctx.requestId
  );
}

export async function DELETE(req: Request) {
  const ctx = await requireApiContext(req, { bucket: 'default' });
  if (!ctx.ok) {
    return ctx.response;
  }

  const url = new URL(req.url);
  const providerId = url.searchParams.get('providerId');
  const modelId = url.searchParams.get('modelId');

  if (providerId) {
    await deleteCustomProvider(ctx.userId, providerId);
    return withRequestIdHeader(
      NextResponse.json({ deleted: true }),
      ctx.requestId
    );
  }

  if (modelId) {
    await deleteCustomModel(ctx.userId, modelId);
    return withRequestIdHeader(
      NextResponse.json({ deleted: true }),
      ctx.requestId
    );
  }

  return jsonErrorResponse({
    code: 'VALIDATION',
    message: 'providerId or modelId query param is required.',
    retryable: false,
    status: 400,
    requestId: ctx.requestId,
  });
}
