import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  MissingKlingKeyError,
  startKlingGeneration,
} from '@/lib/ai/kling';
import { isSupabaseMockMode } from '@/lib/db/env';
import { createStudioJob, listStudioJobs } from '@/lib/db/queries';
import { checkRateLimitAsync } from '@/lib/security/rate-limit';
import type { Json } from '@/types/database';

const StudioJobCreateSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  mediaType: z.enum(['image', 'video']).default('image'),
  mode: z.enum(['t2i', 'i2v', 'i2i']).optional(),
  aspectRatio: z
    .enum(['16:9', '9:16', '1:1', '4:3', '21:9'])
    .default('16:9'),
  sourceImageUrl: z
    .string()
    .refine(
      (val) =>
        val === '' ||
        val.startsWith('https://') ||
        val.startsWith('http://') ||
        val.startsWith('data:image/'),
      'Reference image must be an HTTP(S) URL or data:image URI'
    )
    .optional(),
  modelVersion: z
    .enum(['kling-v1.5', 'kling-v1.6', 'kling-v2-master'])
    .optional(),
  count: z.number().int().min(1).max(4).optional(),
  negativePrompt: z.string().max(1000).optional(),
  seed: z.number().int().min(0).max(2147483647).optional(),
  stylePreset: z
    .enum(['none', 'cinematic', 'photoreal', 'editorial', 'anime', '3d_render'])
    .optional(),
  duration: z.enum(['5', '10']).optional(),
  resolution: z.enum(['720p', '1080p', '4k']).optional(),
  cameraMotion: z
    .enum(['static', 'pan_left', 'pan_right', 'tilt_up', 'zoom_in', 'orbit'])
    .optional(),
  demoPreviewMode: z.boolean().default(false),
});

function resolveStudioMode(
  explicitMode: 't2i' | 'i2v' | 'i2i' | undefined,
  mediaType: 'image' | 'video',
  sourceImageUrl?: string
): 't2i' | 'i2v' | 'i2i' {
  if (explicitMode) return explicitMode;
  if (mediaType === 'video') return 'i2v';
  return sourceImageUrl ? 'i2i' : 't2i';
}

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const jobs = await listStudioJobs(effectiveUserId, 50);
  return NextResponse.json({ ok: true, jobs });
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

  const limit = await checkRateLimitAsync(`${effectiveUserId}:studio`, {
    maxRequestsPerWindow: 20,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: 'Studio generation rate limit exceeded. Please wait briefly.',
        retryAfterSeconds: limit.retryAfterSeconds,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      }
    );
  }

  if (!rawJson.ok) {
    return NextResponse.json(
      { error: 'Invalid JSON payload' },
      { status: 400 }
    );
  }

  let body: z.infer<typeof StudioJobCreateSchema>;
  try {
    body = StudioJobCreateSchema.parse(rawJson.data);
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid studio generation request',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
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
      userId: effectiveUserId,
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
    };

    const job = await createStudioJob({
      userId: effectiveUserId,
      provider: 'kling',
      mode: studioMode,
      prompt: body.prompt,
      settings: settingsPayload as unknown as Json,
      status: task.status === 'processing' ? 'running' : 'queued',
      progress: task.progress ?? 12,
      costUsd: body.mediaType === 'video' ? 0.14 : 0.035,
    });

    return NextResponse.json({ ok: true, job, task }, { status: 201 });
  } catch (err) {
    if (err instanceof MissingKlingKeyError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
        },
        { status: 400 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Failed to launch studio job',
      },
      { status: 502 }
    );
  }
}
