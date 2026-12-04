import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  deleteUserThread,
  listUserThreads,
  restoreUserThread,
  softDeleteUserThread,
  updateUserThread,
} from '@/lib/db/queries';

const UpdateThreadSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(160).optional(),
  isPinned: z.boolean().optional(),
  workspaceId: z.string().nullable().optional(),
  activeModel: z.string().optional(),
  mode: z.enum(['chat', 'compare', 'studio']).optional(),
  restore: z.boolean().optional(),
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
  const cursorParam = url.searchParams.get('cursor') ?? undefined;
  const searchParam = url.searchParams.get('q') ?? undefined;

  const threads = await listUserThreads(effectiveUserId, {
    limit: Number.isFinite(limitParam) ? limitParam : 50,
    offset: Number.isFinite(offsetParam) ? offsetParam : 0,
    cursor: cursorParam,
    search: searchParam,
  });
  return NextResponse.json({ threads });
}

export async function PATCH(req: Request) {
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
    return NextResponse.json(
      { error: 'Invalid thread update payload', details: 'Invalid JSON body' },
      { status: 400 }
    );
  }

  let parsed: z.infer<typeof UpdateThreadSchema>;
  try {
    parsed = UpdateThreadSchema.parse(rawJson.data);
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid thread update payload',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  if (parsed.restore) {
    const restored = await restoreUserThread(effectiveUserId, parsed.id);
    return NextResponse.json({ thread: restored });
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

  const url = new URL(req.url);
  const id = url.searchParams.get('id');
  const permanent = url.searchParams.get('permanent') === 'true';
  if (!id) {
    return NextResponse.json(
      { error: 'Thread id is required' },
      { status: 400 }
    );
  }

  if (permanent) {
    await deleteUserThread(effectiveUserId, id);
  } else {
    await softDeleteUserThread(effectiveUserId, id);
  }
  return NextResponse.json({ deleted: true, permanent });
}
