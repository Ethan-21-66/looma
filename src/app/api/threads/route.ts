import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import {
  DuplicateThreadSchema,
  UpdateThreadSchema,
} from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import {
  deleteUserThread,
  duplicateUserThread,
  emptyUserTrash,
  listUserThreads,
  restoreUserThread,
  softDeleteUserThread,
  updateUserThread,
} from '@/lib/db/queries';

export async function GET(req: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }

  const url = new URL(req.url);
  const limitParam = Number(url.searchParams.get('limit') ?? 50);
  const offsetParam = Number(url.searchParams.get('offset') ?? 0);
  const cursorParam = url.searchParams.get('cursor') ?? undefined;
  const searchParam = url.searchParams.get('q') ?? undefined;

  const threads = await listUserThreads(ctx.userId, {
    limit: Number.isFinite(limitParam) ? limitParam : 50,
    offset: Number.isFinite(offsetParam) ? offsetParam : 0,
    cursor: cursorParam,
    search: searchParam,
  });
  return withRequestIdHeader(NextResponse.json({ threads }), ctx.requestId);
}

export async function PATCH(req: Request) {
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

  if (!rawJson.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid thread update payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsedResult = UpdateThreadSchema.safeParse(rawJson.data);
  if (!parsedResult.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid thread update payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const parsed = parsedResult.data;

  if (parsed.restore) {
    const restored = await restoreUserThread(ctx.userId, parsed.id);
    return withRequestIdHeader(
      NextResponse.json({ thread: restored }),
      ctx.requestId
    );
  }

  const thread = await updateUserThread({
    userId: ctx.userId,
    threadId: parsed.id,
    title: parsed.title,
    isPinned: parsed.isPinned,
    workspaceId: parsed.workspaceId,
    activeModel: parsed.activeModel,
    mode: parsed.mode,
    systemPrompt: parsed.systemPrompt,
    pinnedContext: parsed.pinnedContext?.map((pin) => ({
      ...pin,
      createdAt: pin.createdAt ?? new Date().toISOString(),
    })),
  });

  return withRequestIdHeader(NextResponse.json({ thread }), ctx.requestId);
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

  if (!rawJson.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid JSON payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsed = DuplicateThreadSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid duplicate thread payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const thread = await duplicateUserThread({
    userId: ctx.userId,
    sourceThreadId: parsed.data.sourceThreadId,
    newThreadId: parsed.data.newThreadId,
  });

  if (!thread) {
    return jsonErrorResponse({
      code: 'NOT_FOUND',
      message: 'Source thread not found.',
      retryable: false,
      status: 404,
      requestId: ctx.requestId,
    });
  }

  return withRequestIdHeader(
    NextResponse.json({ ok: true, thread }, { status: 201 }),
    ctx.requestId
  );
}

export async function DELETE(req: Request) {
  const ctx = await requireApiContext(req, { bucket: 'default' });
  if (!ctx.ok) {
    return ctx.response;
  }

  const url = new URL(req.url);
  const emptyTrash = url.searchParams.get('emptyTrash') === 'true';
  if (emptyTrash) {
    const removed = await emptyUserTrash(ctx.userId);
    return withRequestIdHeader(
      NextResponse.json({ deleted: true, emptyTrash: true, removed }),
      ctx.requestId
    );
  }

  const id = url.searchParams.get('id');
  const permanent = url.searchParams.get('permanent') === 'true';
  if (!id) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Thread id is required',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  if (permanent) {
    await deleteUserThread(ctx.userId, id);
  } else {
    await softDeleteUserThread(ctx.userId, id);
  }
  return withRequestIdHeader(
    NextResponse.json({ deleted: true, permanent }),
    ctx.requestId
  );
}
