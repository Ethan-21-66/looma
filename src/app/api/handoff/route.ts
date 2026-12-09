import { NextResponse } from 'next/server';
import {
  formatHandoffSystemPrompt,
  generateHandoffLedger,
} from '@/lib/ai/handoff';
import { requireApiContext } from '@/lib/api/auth-guard';
import { HandoffRequestSchema } from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import {
  ensureThreadExists,
  updateThreadModelAndHandoff,
} from '@/lib/db/queries';

export const maxDuration = 60;

export async function POST(req: Request) {
  const [ctx, rawJsonResult] = await Promise.all([
    requireApiContext(req, { bucket: 'default' }),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch((err: unknown) => ({ ok: false as const, err })),
  ]);

  if (!ctx.ok) {
    return ctx.response;
  }

  if (!rawJsonResult.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message:
        rawJsonResult.err instanceof Error
          ? `Invalid handoff request payload: ${rawJsonResult.err.message}`
          : 'Invalid JSON body',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsed = HandoffRequestSchema.safeParse(rawJsonResult.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid handoff request payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const parsedBody = parsed.data;

  try {
    const [, ledger] = await Promise.all([
      ensureThreadExists({
        threadId: parsedBody.threadId,
        userId: ctx.userId,
        activeModel: parsedBody.nextModelId,
      }),
      generateHandoffLedger({
        previousModelId: parsedBody.previousModelId,
        nextModelId: parsedBody.nextModelId,
        messages: parsedBody.messages,
        previousLedger: parsedBody.previousLedger ?? null,
        orchestratorModelId: parsedBody.orchestratorModelId,
        userId: ctx.userId,
        abortSignal: req.signal,
      }),
    ]);

    await updateThreadModelAndHandoff({
      threadId: parsedBody.threadId,
      userId: ctx.userId,
      activeModel: parsedBody.nextModelId,
      handoffSummary: ledger,
    });

    return withRequestIdHeader(
      NextResponse.json({
        ok: true,
        threadId: parsedBody.threadId,
        activeModel: parsedBody.nextModelId,
        ledger,
        systemPromptPreview: formatHandoffSystemPrompt(ledger),
      }),
      ctx.requestId
    );
  } catch (err) {
    return jsonErrorResponse({
      code: 'UPSTREAM_5XX',
      message:
        err instanceof Error
          ? err.message
          : 'Failed to compute context handoff.',
      retryable: true,
      status: 500,
      requestId: ctx.requestId,
    });
  }
}
