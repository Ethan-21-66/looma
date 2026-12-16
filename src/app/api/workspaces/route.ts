import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import {
  CreateWorkspaceSchema,
  UpdateWorkspaceSchema,
} from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import {
  createUserWorkspace,
  deleteUserWorkspace,
  listUserWorkspaces,
  updateUserWorkspace,
} from '@/lib/db/queries';

export async function GET(req?: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }
  const rawWorkspaces = await listUserWorkspaces(ctx.userId);
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const workspaces = rawWorkspaces.filter((ws) => {
    const nameKey = ws.name.trim().toLowerCase();
    if (seenIds.has(ws.id) || seenNames.has(nameKey)) return false;
    seenIds.add(ws.id);
    seenNames.add(nameKey);
    return true;
  });
  return withRequestIdHeader(
    NextResponse.json({ workspaces }),
    ctx.requestId
  );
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
      message: 'Invalid workspace payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsedResult = CreateWorkspaceSchema.safeParse(rawJson.data);
  if (!parsedResult.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid workspace payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const parsed = parsedResult.data;

  const workspace = await createUserWorkspace({
    userId: ctx.userId,
    name: parsed.name,
    icon: parsed.icon,
    color: parsed.color,
    systemPrompt: parsed.systemPrompt ?? null,
  });

  return withRequestIdHeader(
    NextResponse.json({ workspace }, { status: 201 }),
    ctx.requestId
  );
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
      message: 'Invalid workspace update payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsedResult = UpdateWorkspaceSchema.safeParse(rawJson.data);
  if (!parsedResult.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid workspace update payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const parsed = parsedResult.data;

  const workspace = await updateUserWorkspace({
    userId: ctx.userId,
    workspaceId: parsed.id,
    name: parsed.name,
    icon: parsed.icon,
    color: parsed.color,
    systemPrompt: parsed.systemPrompt,
  });

  return withRequestIdHeader(NextResponse.json({ workspace }), ctx.requestId);
}

export async function DELETE(req: Request) {
  const ctx = await requireApiContext(req, { bucket: 'default' });
  if (!ctx.ok) {
    return ctx.response;
  }

  const id = new URL(req.url).searchParams.get('id');
  if (!id) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Workspace id is required',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  await deleteUserWorkspace(ctx.userId, id);
  return withRequestIdHeader(
    NextResponse.json({ deleted: true }),
    ctx.requestId
  );
}
