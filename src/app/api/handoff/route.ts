import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  formatHandoffSystemPrompt,
  generateHandoffLedger,
} from '@/lib/ai/handoff';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  ensureThreadExists,
  updateThreadModelAndHandoff,
} from '@/lib/db/queries';

const HandoffRequestSchema = z.object({
  threadId: z.string().min(1),
  previousModelId: z.string().min(1),
  nextModelId: z.string().min(1),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'system']),
        content: z.string(),
      })
    )
    .default([]),
  previousLedger: z
    .object({
      goal: z.string(),
      decisions: z.array(z.string()),
      constraints: z.array(z.string()),
      currentState: z.string(),
      openQuestions: z.array(z.string()),
      lastModelId: z.string(),
      updatedAt: z.string(),
    })
    .nullable()
    .optional(),
});

export async function POST(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const effectiveUserId = userId ?? 'local-dev-user';

  let parsedBody;
  try {
    const json = await req.json();
    parsedBody = HandoffRequestSchema.parse(json);
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid handoff request payload',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  await ensureThreadExists({
    threadId: parsedBody.threadId,
    userId: effectiveUserId,
    activeModel: parsedBody.nextModelId,
  });

  const ledger = await generateHandoffLedger({
    previousModelId: parsedBody.previousModelId,
    nextModelId: parsedBody.nextModelId,
    messages: parsedBody.messages,
    previousLedger: parsedBody.previousLedger ?? null,
    userId: effectiveUserId,
  });

  await updateThreadModelAndHandoff({
    threadId: parsedBody.threadId,
    userId: effectiveUserId,
    activeModel: parsedBody.nextModelId,
    handoffSummary: ledger,
  });

  return NextResponse.json({
    ok: true,
    threadId: parsedBody.threadId,
    activeModel: parsedBody.nextModelId,
    ledger,
    systemPromptPreview: formatHandoffSystemPrompt(ledger),
  });
}
