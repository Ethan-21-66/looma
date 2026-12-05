import { NextResponse } from 'next/server';
import {
  cancelMockMediaTask,
  MissingKlingKeyError,
  pollKlingTaskStatus,
  startKlingGeneration,
} from '@/lib/ai/kling';
import { requireApiContext } from '@/lib/api/auth-guard';
import { StudioJobCreateSchema } from '@/lib/api/contracts';
import {
  jsonErrorResponse,
  normalizeProviderError,
  withRequestIdHeader,
} from '@/lib/api/errors';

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
      message: 'Invalid media generation request',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const body = parsed.data;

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
    return withRequestIdHeader(
      NextResponse.json({ ok: true, task }, { status: 201 }),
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
    return jsonErrorResponse(
      normalizeProviderError(err, {
        provider: 'kling',
        requestId: ctx.requestId,
        fallbackCode: 'UPSTREAM_5XX',
      })
    );
  }
}

export async function GET(req: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }

  const url = new URL(req.url);
  const taskId = url.searchParams.get('taskId');
  const mediaType =
    url.searchParams.get('mediaType') === 'video' ? 'video' : 'image';

  if (!taskId) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Missing taskId',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  try {
    const task = await pollKlingTaskStatus({
      taskId,
      mediaType,
      userId: ctx.userId,
    });
    return withRequestIdHeader(
      NextResponse.json({ ok: true, task }),
      ctx.requestId
    );
  } catch (err) {
    return jsonErrorResponse(
      normalizeProviderError(err, {
        provider: 'kling',
        requestId: ctx.requestId,
        fallbackCode: 'UPSTREAM_5XX',
      })
    );
  }
}

export async function DELETE(req: Request) {
  const ctx = await requireApiContext(req, { bucket: 'studio' });
  if (!ctx.ok) {
    return ctx.response;
  }

  const url = new URL(req.url);
  const taskId = url.searchParams.get('taskId');
  if (!taskId) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Missing taskId',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const cancelled = cancelMockMediaTask(taskId);
  return withRequestIdHeader(
    NextResponse.json({
      ok: true,
      taskId,
      status: cancelled?.status ?? 'cancelled',
    }),
    ctx.requestId
  );
}
