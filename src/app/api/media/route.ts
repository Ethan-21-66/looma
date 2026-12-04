import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  cancelMockMediaTask,
  pollKlingTaskStatus,
  startKlingGeneration,
} from '@/lib/ai/kling';
import { isSupabaseMockMode } from '@/lib/db/env';

const MediaCreateSchema = z.object({
  prompt: z.string().min(1).max(2000),
  mediaType: z.enum(['image', 'video']).default('image'),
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
});

export async function POST(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body;
  try {
    body = MediaCreateSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid media generation request',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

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
      userId: userId ?? 'local-dev-user',
    });
    return NextResponse.json({ ok: true, task }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Failed to start generation',
      },
      { status: 502 }
    );
  }
}

export async function GET(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(req.url);
  const taskId = url.searchParams.get('taskId');
  const mediaType =
    url.searchParams.get('mediaType') === 'video' ? 'video' : 'image';

  if (!taskId) {
    return NextResponse.json({ error: 'Missing taskId' }, { status: 400 });
  }

  try {
    const task = await pollKlingTaskStatus({
      taskId,
      mediaType,
      userId: userId ?? 'local-dev-user',
    });
    return NextResponse.json({ ok: true, task });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Polling failed',
      },
      { status: 502 }
    );
  }
}

export async function DELETE(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(req.url);
  const taskId = url.searchParams.get('taskId');
  if (!taskId) {
    return NextResponse.json({ error: 'Missing taskId' }, { status: 400 });
  }

  const cancelled = cancelMockMediaTask(taskId);
  return NextResponse.json({
    ok: true,
    taskId,
    status: cancelled?.status ?? 'cancelled',
  });
}
