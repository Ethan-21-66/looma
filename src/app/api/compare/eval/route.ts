import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import { SaveArenaEvalSchema } from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import { listArenaEvals, saveArenaEval } from '@/lib/db/queries';
import { recordModelCallTrace } from '@/lib/telemetry/tracer';

export async function GET(req?: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }
  const evals = await listArenaEvals(ctx.userId);
  return withRequestIdHeader(NextResponse.json({ evals }), ctx.requestId);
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

  const parsed = SaveArenaEvalSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid arena eval payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const saved = await saveArenaEval({
    userId: ctx.userId,
    threadId: parsed.data.threadId ?? null,
    compareGroupId: parsed.data.compareGroupId,
    blindMode: parsed.data.blindMode,
    winnerModel: parsed.data.winnerModel ?? null,
    judgeModel: parsed.data.judgeModel ?? null,
    judgeScores: parsed.data.judgeScores,
    notes: parsed.data.notes ?? null,
    lineupName: parsed.data.lineupName ?? null,
    models: parsed.data.models ?? [],
  });

  if (parsed.data.winnerModel) {
    recordModelCallTrace({
      userId: ctx.userId,
      threadId: parsed.data.threadId ?? null,
      policy: 'arena_vote',
      requestedModelId: parsed.data.winnerModel,
      selectedModelId: parsed.data.winnerModel,
      reason: parsed.data.notes
        ? `Arena winner: ${parsed.data.notes}`
        : 'Arena winner vote',
      latencyMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      requestId: ctx.requestId,
      status: 'ok',
    });
  }

  return withRequestIdHeader(
    NextResponse.json({ ok: true, eval: saved }, { status: 201 }),
    ctx.requestId
  );
}
