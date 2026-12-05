import { NextResponse } from 'next/server';
import {
  MissingKlingKeyError,
  startKlingGeneration,
} from '@/lib/ai/kling';
import { requireApiContext } from '@/lib/api/auth-guard';
import { StudioJobCreateSchema } from '@/lib/api/contracts';
import {
  jsonErrorResponse,
  normalizeProviderError,
  withRequestIdHeader,
} from '@/lib/api/errors';
import {
  createStudioJob,
  findStudioJobByIdempotencyKey,
  listStudioJobs,
} from '@/lib/db/queries';
import type { Json } from '@/types/database';

export const maxDuration = 60;

function resolveStudioMode(
  explicitMode: 't2i' | 'i2v' | 'i2i' | undefined,
  mediaType: 'image' | 'video',
  sourceImageUrl?: string
): 't2i' | 'i2v' | 'i2i' {
  if (explicitMode) return explicitMode;
  if (mediaType === 'video') return 'i2v';
  return sourceImageUrl ? 'i2i' : 't2i';
}

export async function GET(req?: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }
  const jobs = await listStudioJobs(ctx.userId, 50);
  return withRequestIdHeader(
    NextResponse.json({ ok: true, jobs }),
    ctx.requestId
  );
}

export async function POST(req: Request) {
  const [ctx, rawJson] = await Promise.all([
    requireApiContext(req, { bucket: 'studio' }),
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
      message: 'Invalid JSON payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsed = StudioJobCreateSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid studio generation request',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const body = parsed.data;

  if (body.idempotencyKey) {
    const existing = await findStudioJobByIdempotencyKey(
      ctx.userId,
      body.idempotencyKey
    );
    if (existing) {
      return withRequestIdHeader(
        NextResponse.json({ ok: true, job: existing, deduplicated: true }),
        ctx.requestId
      );
    }
  }

  const studioMode = resolveStudioMode(
    body.mode,
    body.mediaType,
    body.sourceImageUrl
  );

  try {
    const task = await startKlingGeneration({
      prompt: body.prompt,
      mediaType: body.mediaType,
      aspectRatio: body.aspectRatio,
      sourceImageUrl: body.sourceImageUrl || undefined,
      modelVersion: body.modelVersion,
      count: body.count,
      negativePrompt: body.negativePrompt,
      seed: body.seed,
      stylePreset: body.stylePreset,
      duration: body.duration,
      resolution: body.resolution,
      cameraMotion: body.cameraMotion,
      userId: ctx.userId,
      demoPreviewMode: body.demoPreviewMode,
    });

    const settingsPayload: Record<string, unknown> = {
      mediaType: body.mediaType,
      aspectRatio: body.aspectRatio,
      modelVersion: task.modelVersion,
      count: task.count ?? 1,
      negativePrompt: body.negativePrompt ?? null,
      seed: body.seed ?? null,
      stylePreset: task.stylePreset ?? 'none',
      duration: task.duration ?? null,
      resolution: task.resolution ?? '1080p',
      cameraMotion: task.cameraMotion ?? 'static',
      sourceImageUrl: body.sourceImageUrl ?? null,
      externalTaskId: task.taskId,
      source: task.source,
      etaSeconds: task.etaSeconds ?? (body.mediaType === 'video' ? 45 : 15),
      idempotencyKey: body.idempotencyKey ?? null,
    };

    const job = await createStudioJob({
      userId: ctx.userId,
      provider: 'kling',
      mode: studioMode,
      prompt: body.prompt,
      settings: settingsPayload as unknown as Json,
      status: task.status === 'processing' ? 'running' : 'queued',
      progress: task.progress ?? 12,
      idempotencyKey: body.idempotencyKey ?? null,
      costUsd: body.mediaType === 'video' ? 0.14 : 0.035,
    });

    return withRequestIdHeader(
      NextResponse.json({ ok: true, job, task }, { status: 201 }),
      ctx.requestId
    );
  } catch (err) {
    if (err instanceof MissingKlingKeyError) {
      return jsonErrorResponse({
        code: 'KEY_MISSING',
        provider: 'kling',
        message: err.message,
        retryable: false,
        status: 400,
        requestId: ctx.requestId,
      });
    }
    const normalized = normalizeProviderError(err, {
      provider: 'kling',
      requestId: ctx.requestId,
      fallbackCode: 'UPSTREAM_5XX',
    });
    return jsonErrorResponse(normalized);
  }
}
