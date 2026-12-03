import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  deleteUserThread,
  listUserThreads,
  updateUserThread,
} from '@/lib/db/queries';

const UpdateThreadSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(160).optional(),
  isPinned: z.boolean().optional(),
  workspaceId: z.string().nullable().optional(),
  activeModel: z.string().optional(),
  mode: z.enum(['chat', 'compare', 'studio']).optional(),
});

export async function GET(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const url = new URL(req.url);
  const limitParam = Number(url.searchParams.get('limit') ?? 50);
  const offsetParam = Number(url.searchParams.get('offset') ?? 0);
  const searchParam = url.searchParams.get('q') ?? undefined;

  const threads = await listUserThreads(effectiveUserId, {
    limit: Number.isFinite(limitParam) ? limitParam : 50,
    offset: Number.isFinite(offsetParam) ? offsetParam : 0,
    search: searchParam,
  });
  return NextResponse.json({ threads });
}

export async function PATCH(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';

  let parsed: z.infer<typeof UpdateThreadSchema>;
  try {
    parsed = UpdateThreadSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid thread update payload',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  const thread = await updateUserThread({
    userId: effectiveUserId,
    threadId: parsed.id,
    title: parsed.title,
    isPinned: parsed.isPinned,
    workspaceId: parsed.workspaceId,
    activeModel: parsed.activeModel,
    mode: parsed.mode,
  });

  return NextResponse.json({ thread });
}

export async function DELETE(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';

  const id = new URL(req.url).searchParams.get('id');
  if (!id) {
    return NextResponse.json(
      { error: 'Thread id is required' },
      { status: 400 }
    );
  }

  await deleteUserThread(effectiveUserId, id);
  return NextResponse.json({ deleted: true });
}
