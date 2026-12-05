import { NextResponse } from 'next/server';
import { generateThreadTitleWithOrchestrator } from '@/lib/ai/orchestrator';
import { requireApiContext } from '@/lib/api/auth-guard';
import { TitleRequestSchema } from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import { updateUserThread } from '@/lib/db/queries';

export const maxDuration = 60;

export async function POST(req: Request) {
  const [ctx, rawJsonResult] = await Promise.all([
    requireApiContext(req, { bucket: 'default' }),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);

  if (!ctx.ok) {
    return ctx.response;
  }

  if (!rawJsonResult.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid JSON body',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsed = TitleRequestSchema.safeParse(rawJsonResult.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid title payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const result = await generateThreadTitleWithOrchestrator({
    userMessage: parsed.data.userMessage,
    assistantMessage: parsed.data.assistantMessage,
    orchestratorModelId: parsed.data.orchestratorModelId,
    fallbackModelId: parsed.data.fallbackModelId,
    userId: ctx.userId,
    abortSignal: req.signal,
  });

  try {
    await updateUserThread({
      userId: ctx.userId,
      threadId: parsed.data.threadId,
      title: result.text,
    });
  } catch (err) {
    console.warn('Auto-title thread update soft-failed:', err);
  }

  return withRequestIdHeader(
    NextResponse.json({
      ok: true,
      threadId: parsed.data.threadId,
      title: result.text,
      modelId: result.modelId,
      liveLlmUsed: result.liveLlmUsed,
    }),
    ctx.requestId
  );
}
