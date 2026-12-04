import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  cancelMockMediaTask,
  type KlingCameraMotion,
  type KlingModelVersion,
  type KlingStylePreset,
  type MediaResolution,
  MissingKlingKeyError,
  pollKlingTaskStatus,
  startKlingGeneration,
} from '@/lib/ai/kling';
import { isSupabaseMockMode } from '@/lib/db/env';
import { getStudioJobById, updateStudioJob } from '@/lib/db/queries';
import { checkRateLimitAsync } from '@/lib/security/rate-limit';
import type { Json } from '@/types/database';

const PatchStudioJobSchema = z.object({
  action: z.enum(['retry', 'cancel']),
  demoPreviewMode: z.boolean().default(false),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const { id } = await context.params;

  const job = await getStudioJobById(effectiveUserId, id);
  if (!job) {
    return NextResponse.json({ error: 'Studio job not found' }, { status: 404 });
  }

  if (job.status === 'done' || job.status === 'cancelled' || job.status === 'failed') {
    return NextResponse.json({ ok: true, job });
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
      userId: effectiveUserId,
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
      userId: effectiveUserId,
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

    return NextResponse.json({ ok: true, job: updated ?? job, task: polled });
  } catch (err) {
    const failed = await updateStudioJob({
      userId: effectiveUserId,
      jobId: job.id,
      status: 'failed',
      errorMessage: err instanceof Error ? err.message : 'Polling failed',
    });
    return NextResponse.json({ ok: false, job: failed ?? job }, { status: 502 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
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
  const limit = await checkRateLimitAsync(`${effectiveUserId}:studio`, {
    maxRequestsPerWindow: 25,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Studio rate limit exceeded.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      }
    );
  }

  if (!rawJson.ok) {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const parsed = PatchStudioJobSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid action payload' },
      { status: 400 }
    );
  }

  const { id } = await context.params;
  const job = await getStudioJobById(effectiveUserId, id);
  if (!job) {
    return NextResponse.json({ error: 'Studio job not found' }, { status: 404 });
  }

  const settings =
    job.settings && typeof job.settings === 'object'
      ? (job.settings as Record<string, unknown>)
      : {};

  if (parsed.data.action === 'cancel') {
    const externalId =
      typeof settings.externalTaskId === 'string'
        ? settings.externalTaskId
        : job.id;
    cancelMockMediaTask(externalId);
    const updated = await updateStudioJob({
      userId: effectiveUserId,
      jobId: job.id,
      status: 'cancelled',
      progress: 0,
    });
    return NextResponse.json({ ok: true, job: updated ?? job });
  }

  // Retry action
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
      userId: effectiveUserId,
      demoPreviewMode: parsed.data.demoPreviewMode,
    });

    const updated = await updateStudioJob({
      userId: effectiveUserId,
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

    return NextResponse.json({ ok: true, job: updated ?? job, task });
  } catch (err) {
    if (err instanceof MissingKlingKeyError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Retry failed' },
      { status: 502 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const { id } = await context.params;
  const job = await getStudioJobById(effectiveUserId, id);
  if (!job) {
    return NextResponse.json({ error: 'Studio job not found' }, { status: 404 });
  }
  const settings =
    job.settings && typeof job.settings === 'object'
      ? (job.settings as Record<string, unknown>)
      : {};
  const externalId =
    typeof settings.externalTaskId === 'string'
      ? settings.externalTaskId
      : job.id;
  cancelMockMediaTask(externalId);

  const updated = await updateStudioJob({
    userId: effectiveUserId,
    jobId: job.id,
    status: 'cancelled',
    progress: 0,
  });

  return NextResponse.json({ ok: true, job: updated ?? job });
}
