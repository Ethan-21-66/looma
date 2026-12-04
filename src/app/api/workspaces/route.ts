import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  createUserWorkspace,
  deleteUserWorkspace,
  listUserWorkspaces,
  updateUserWorkspace,
} from '@/lib/db/queries';

const CreateWorkspaceSchema = z.object({
  name: z.string().min(1).max(50),
  icon: z.string().max(32).default('folder'),
  color: z.string().max(24).default('#E04422'),
  systemPrompt: z.string().max(4000).nullable().optional(),
});

const UpdateWorkspaceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(50).optional(),
  icon: z.string().max(32).optional(),
  color: z.string().max(24).optional(),
  systemPrompt: z.string().max(4000).nullable().optional(),
});

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const workspaces = await listUserWorkspaces(effectiveUserId);
  return NextResponse.json({ workspaces });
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
  if (!rawJson.ok) {
    return NextResponse.json({ error: 'Invalid workspace payload' }, { status: 400 });
  }

  let parsed: z.infer<typeof CreateWorkspaceSchema>;
  try {
    parsed = CreateWorkspaceSchema.parse(rawJson.data);
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid workspace payload',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  const workspace = await createUserWorkspace({
    userId: effectiveUserId,
    name: parsed.name,
    icon: parsed.icon,
    color: parsed.color,
    systemPrompt: parsed.systemPrompt ?? null,
  });

  return NextResponse.json({ workspace }, { status: 201 });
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
      { error: 'Invalid workspace update payload' },
      { status: 400 }
    );
  }

  let parsed: z.infer<typeof UpdateWorkspaceSchema>;
  try {
    parsed = UpdateWorkspaceSchema.parse(rawJson.data);
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid workspace update payload',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  const workspace = await updateUserWorkspace({
    userId: effectiveUserId,
    workspaceId: parsed.id,
    name: parsed.name,
    icon: parsed.icon,
    color: parsed.color,
    systemPrompt: parsed.systemPrompt,
  });

  return NextResponse.json({ workspace });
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
      { error: 'Workspace id is required' },
      { status: 400 }
    );
  }

  await deleteUserWorkspace(effectiveUserId, id);
  return NextResponse.json({ deleted: true });
}
