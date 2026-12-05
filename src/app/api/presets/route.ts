import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import {
  CreatePresetSchema,
  PatchPresetSchema,
} from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import {
  deletePromptPreset,
  listPromptPresets,
  upsertPromptPreset,
} from '@/lib/db/queries';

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

export async function GET(req?: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }
  const presets = await listPromptPresets(ctx.userId);
  return withRequestIdHeader(
    NextResponse.json({ ok: true, presets: presets.map(toPresetResponse) }),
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
      message: 'Invalid JSON payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const parsed = CreatePresetSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid preset payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const preset = await upsertPromptPreset({
    ...parsed.data,
    userId: ctx.userId,
  });
  return withRequestIdHeader(
    NextResponse.json(
      { ok: true, preset: toPresetResponse(preset) },
      { status: 201 }
    ),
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
      message: 'Invalid JSON payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const parsed = PatchPresetSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid preset update',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const existing = (await listPromptPresets(ctx.userId)).find(
    (p) => p.id === parsed.data.id
  );
  if (!existing) {
    return jsonErrorResponse({
      code: 'NOT_FOUND',
      message: 'Preset not found',
      retryable: false,
      status: 404,
      requestId: ctx.requestId,
    });
  }

  const preset = await upsertPromptPreset({
    id: existing.id,
    userId: ctx.userId,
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
  return withRequestIdHeader(
    NextResponse.json({ ok: true, preset: toPresetResponse(preset) }),
    ctx.requestId
  );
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
      message: 'Preset id is required',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  await deletePromptPreset(ctx.userId, id);
  return withRequestIdHeader(
    NextResponse.json({ ok: true, id }),
    ctx.requestId
  );
}
