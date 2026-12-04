import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseMockMode } from '@/lib/db/env';
import { listArenaEvals, saveArenaEval } from '@/lib/db/queries';
import { recordModelCallTrace } from '@/lib/telemetry/tracer';

const SaveArenaEvalSchema = z.object({
  threadId: z.string().nullable().optional(),
  compareGroupId: z.string().min(1),
  blindMode: z.boolean().optional(),
  winnerModel: z.string().nullable().optional(),
  judgeModel: z.string().nullable().optional(),
  judgeScores: z
    .array(
      z.object({
        modelId: z.string(),
        score: z.number(),
        reasoning: z.string(),
      })
    )
    .optional(),
  notes: z.string().max(1000).nullable().optional(),
  lineupName: z.string().max(120).nullable().optional(),
  models: z.array(z.string()).optional(),
});

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const evals = await listArenaEvals(effectiveUserId);
  return NextResponse.json({ evals });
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
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }
  const parsed = SaveArenaEvalSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid arena eval payload', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const saved = await saveArenaEval({
    userId: effectiveUserId,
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
      userId: effectiveUserId,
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
      status: 'ok',
    });
  }

  return NextResponse.json({ ok: true, eval: saved }, { status: 201 });
}
