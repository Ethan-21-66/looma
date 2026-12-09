import { NextResponse } from 'next/server';
import {
  cancelKlingTask,
  type KlingCameraMotion,
  type KlingModelVersion,
  type KlingStylePreset,
  type MediaResolution,
  MissingKlingKeyError,
  pollKlingTaskStatus,
  startKlingGeneration,
} from '@/lib/ai/kling';
import { requireApiContext } from '@/lib/api/auth-guard';
import { PatchStudioJobSchema } from '@/lib/api/contracts';
import {
  jsonErrorResponse,
  normalizeProviderError,
  withRequestIdHeader,
} from '@/lib/api/errors';
import {
  getStudioJobById,
  mirrorRemoteMediaToStorage,
  updateStudioJob,
} from '@/lib/db/queries';
import { scheduleAfter } from '@/lib/telemetry/tracer';
import type { Json } from '@/types/database';

export const maxDuration = 60;

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }
  const { id } = await context.params;

  const job = await getStudioJobById(ctx.userId, id);
  if (!job) {
    return jsonErrorResponse({
      code: 'NOT_FOUND',
      message: 'Studio job not found',
      retryable: false,
      status: 404,
      requestId: ctx.requestId,
    });
  }

  if (job.status === 'done' || job.status === 'cancelled' || job.status === 'failed') {
    return withRequestIdHeader(
      NextResponse.json({ ok: true, job }),
      ctx.requestId
    );
  }

  const settings =
    job.settings && typeof job.settings === 'object'
      ? (job.settings as Record<string, unknown>)
      : {};
  const externalTaskId =
    typeof settings.externalTaskId === 'string'
      ? settings.externalTaskId
      : job.id;
  const mediaType =
    settings.mediaType === 'video' || job.mode === 'i2v' ? 'video' : 'image';
  const isMockSource = settings.source === 'mock';

  try {
    const polled = await pollKlingTaskStatus({
      taskId: externalTaskId,
      mediaType,
      mode: job.mode,
      hasSourceImage: Boolean(settings.sourceImageUrl),
      userId: ctx.userId,
      demoPreviewMode: isMockSource,
      prompt: job.prompt,
      aspectRatio:
        typeof settings.aspectRatio === 'string' ? settings.aspectRatio : '16:9',
      stylePreset: settings.stylePreset as KlingStylePreset | undefined,
      resolution: settings.resolution as MediaResolution | undefined,
    });

    const mappedStatus: 'queued' | 'running' | 'done' | 'failed' | 'cancelled' =
      polled.status === 'succeed'
        ? 'done'
        : polled.status === 'failed'
          ? 'failed'
          : polled.status === 'cancelled'
            ? 'cancelled'
            : polled.status === 'processing'
              ? 'running'
              : 'queued';

    const nextSettings: Record<string, unknown> = {
      ...settings,
      mediaUrls: polled.mediaUrls ?? (polled.mediaUrl ? [polled.mediaUrl] : []),
      etaSeconds: polled.etaSeconds ?? 0,
    };

    const updated = await updateStudioJob({
      userId: ctx.userId,
      jobId: job.id,
      status: mappedStatus,
      progress:
        mappedStatus === 'done'
          ? 100
          : (polled.progress ?? Math.min(90, job.progress + 25)),
      resultUrl: polled.mediaUrl ?? job.result_url,
      errorMessage: polled.error ?? null,
      settings: nextSettings as unknown as Json,
    });

    if (
      mappedStatus === 'done' &&
      polled.mediaUrl &&
      !polled.mediaUrl.startsWith('data:') &&
      !job.storage_path
    ) {
      const urlToMirror = polled.mediaUrl;
      scheduleAfter(async () => {
        const mirrored = await mirrorRemoteMediaToStorage({
          userId: ctx.userId,
          jobId: job.id,
          remoteUrl: urlToMirror,
          mediaType,
        });
        if (mirrored.storagePath) {
          await updateStudioJob({
            userId: ctx.userId,
            jobId: job.id,
            storagePath: mirrored.storagePath,
            resultUrl: mirrored.mirroredUrl ?? urlToMirror,
          });
        }
      });
    }

    return withRequestIdHeader(
      NextResponse.json({ ok: true, job: updated ?? job, task: polled }),
      ctx.requestId
    );
  } catch (err) {
    const failed = await updateStudioJob({
      userId: ctx.userId,
      jobId: job.id,
      status: 'failed',
      errorMessage: err instanceof Error ? err.message : 'Polling failed',
    });
    return withRequestIdHeader(
      NextResponse.json({ ok: false, job: failed ?? job }, { status: 502 }),
      ctx.requestId
    );
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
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
      message: 'Invalid JSON body',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const parsed = PatchStudioJobSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid action payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const { id } = await context.params;
  const job = await getStudioJobById(ctx.userId, id);
  if (!job) {
    return jsonErrorResponse({
      code: 'NOT_FOUND',
      message: 'Studio job not found',
      retryable: false,
      status: 404,
      requestId: ctx.requestId,
    });
  }

  const settings =
    job.settings && typeof job.settings === 'object'
      ? (job.settings as Record<string, unknown>)
      : {};

  if (parsed.data.action === 'favorite') {
    const updated = await updateStudioJob({
      userId: ctx.userId,
      jobId: job.id,
      isFavorite:
        parsed.data.isFavorite !== undefined
          ? parsed.data.isFavorite
          : !job.is_favorite,
    });
    return withRequestIdHeader(
      NextResponse.json({ ok: true, job: updated ?? job }),
      ctx.requestId
    );
  }

  if (parsed.data.action === 'cancel') {
    const externalId =
      typeof settings.externalTaskId === 'string'
        ? settings.externalTaskId
        : job.id;
    const cancelMediaType =
      settings.mediaType === 'video' || job.mode === 'i2v' ? 'video' : 'image';
    await cancelKlingTask({
      taskId: externalId,
      mediaType: cancelMediaType,
      mode: job.mode,
      hasSourceImage: Boolean(settings.sourceImageUrl),
      userId: ctx.userId,
    });
    const updated = await updateStudioJob({
      userId: ctx.userId,
      jobId: job.id,
      status: 'cancelled',
      progress: 0,
    });
    return withRequestIdHeader(
      NextResponse.json({ ok: true, job: updated ?? job }),
      ctx.requestId
    );
  }

  const mediaType =
    settings.mediaType === 'video' || job.mode === 'i2v' ? 'video' : 'image';
  try {
    const task = await startKlingGeneration({
      prompt: job.prompt,
      mediaType,
      aspectRatio:
        typeof settings.aspectRatio === 'string' ? settings.aspectRatio : '16:9',
      sourceImageUrl:
        typeof settings.sourceImageUrl === 'string'
          ? settings.sourceImageUrl
          : undefined,
      modelVersion: settings.modelVersion as KlingModelVersion | undefined,
      count: typeof settings.count === 'number' ? settings.count : 1,
      negativePrompt:
        typeof settings.negativePrompt === 'string'
          ? settings.negativePrompt
          : undefined,
      seed: typeof settings.seed === 'number' ? settings.seed : undefined,
      stylePreset: settings.stylePreset as KlingStylePreset | undefined,
      duration:
        settings.duration === '5' || settings.duration === '10'
          ? settings.duration
          : undefined,
      resolution: settings.resolution as MediaResolution | undefined,
      cameraMotion: settings.cameraMotion as KlingCameraMotion | undefined,
      userId: ctx.userId,
      demoPreviewMode: parsed.data.demoPreviewMode,
    });

    const updated = await updateStudioJob({
      userId: ctx.userId,
      jobId: job.id,
      status: 'queued',
      progress: task.progress ?? 12,
      resultUrl: null,
      errorMessage: null,
      settings: {
        ...settings,
        externalTaskId: task.taskId,
        source: task.source,
        etaSeconds: task.etaSeconds ?? (mediaType === 'video' ? 45 : 15),
      } as unknown as Json,
    });

    return withRequestIdHeader(
      NextResponse.json({ ok: true, job: updated ?? job, task }),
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

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await requireApiContext(req, { bucket: 'studio' });
  if (!ctx.ok) {
    return ctx.response;
  }
  const { id } = await context.params;
  const job = await getStudioJobById(ctx.userId, id);
  if (!job) {
    return jsonErrorResponse({
      code: 'NOT_FOUND',
      message: 'Studio job not found',
      retryable: false,
      status: 404,
      requestId: ctx.requestId,
    });
  }
  const settings =
    job.settings && typeof job.settings === 'object'
      ? (job.settings as Record<string, unknown>)
      : {};
  const externalId =
    typeof settings.externalTaskId === 'string'
      ? settings.externalTaskId
      : job.id;
  const delMediaType =
    settings.mediaType === 'video' || job.mode === 'i2v' ? 'video' : 'image';
  await cancelKlingTask({
    taskId: externalId,
    mediaType: delMediaType,
    mode: job.mode,
    hasSourceImage: Boolean(settings.sourceImageUrl),
    userId: ctx.userId,
  });

  const updated = await updateStudioJob({
    userId: ctx.userId,
    jobId: job.id,
    status: 'cancelled',
    progress: 0,
  });

  return withRequestIdHeader(
    NextResponse.json({ ok: true, job: updated ?? job }),
    ctx.requestId
  );
}
