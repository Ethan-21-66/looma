import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { pollKlingTaskStatus, startKlingGeneration } from '@/lib/ai/kling';
import { isSupabaseMockMode } from '@/lib/db/env';

const MediaCreateSchema = z.object({
  prompt: z.string().min(1).max(2000),
  mediaType: z.enum(['image', 'video']).default('image'),
  aspectRatio: z.enum(['16:9', '9:16', '1:1']).default('16:9'),
  sourceImageUrl: z.string().url().optional().or(z.literal('')),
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
