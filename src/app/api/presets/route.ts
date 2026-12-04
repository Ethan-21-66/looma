import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  deletePromptPreset,
  listPromptPresets,
  upsertPromptPreset,
} from '@/lib/db/queries';

const CreatePresetSchema = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(1).max(120),
  command: z.string().trim().min(1).max(40),
  prompt: z.string().trim().min(1).max(8000),
  mode: z.enum(['chat', 'compare']).default('chat'),
  preferredModel: z.string().nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

const PatchPresetSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(120).optional(),
  command: z.string().trim().min(1).max(40).optional(),
  prompt: z.string().trim().min(1).max(8000).optional(),
  mode: z.enum(['chat', 'compare']).optional(),
  preferredModel: z.string().nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

function toPresetResponse(row: {
  id: string;
  user_id: string;
  slash_command: string;
  title: string;
  prompt_template: string;
  preferred_model: string | null;
  mode?: string;
  sort_order?: number;
  created_at: string;
}) {
  return {
    ...row,
    command: row.slash_command,
    prompt: row.prompt_template,
    mode: row.mode === 'compare' ? ('compare' as const) : ('chat' as const),
  };
}

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const presets = await listPromptPresets(userId ?? 'local-dev-user');
  return NextResponse.json({ ok: true, presets: presets.map(toPresetResponse) });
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
  if (!rawJson.ok) {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = CreatePresetSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid preset payload', details: parsed.error.message },
      { status: 400 }
    );
  }
  const preset = await upsertPromptPreset({
    ...parsed.data,
    userId: userId ?? 'local-dev-user',
  });
  return NextResponse.json(
    { ok: true, preset: toPresetResponse(preset) },
    { status: 201 }
  );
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
  if (!rawJson.ok) {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = PatchPresetSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid preset update', details: parsed.error.message },
      { status: 400 }
    );
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const existing = (await listPromptPresets(effectiveUserId)).find(
    (p) => p.id === parsed.data.id
  );
  if (!existing) {
    return NextResponse.json({ error: 'Preset not found' }, { status: 404 });
  }

  const preset = await upsertPromptPreset({
    id: existing.id,
    userId: effectiveUserId,
    title: parsed.data.title ?? existing.title,
    command: parsed.data.command ?? existing.slash_command,
    prompt: parsed.data.prompt ?? existing.prompt_template,
    mode: parsed.data.mode ?? (existing.mode === 'compare' ? 'compare' : 'chat'),
    preferredModel:
      parsed.data.preferredModel !== undefined
        ? parsed.data.preferredModel
        : existing.preferred_model,
    sortOrder: parsed.data.sortOrder ?? existing.sort_order,
  });
  return NextResponse.json({ ok: true, preset: toPresetResponse(preset) });
}

export async function DELETE(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const id = new URL(req.url).searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Preset id is required' }, { status: 400 });
  }
  await deletePromptPreset(userId ?? 'local-dev-user', id);
  return NextResponse.json({ ok: true, id });
}
