import { NextResponse } from 'next/server';
import { enhancePromptWithOrchestrator } from '@/lib/ai/orchestrator';
import { requireApiContext } from '@/lib/api/auth-guard';
import { EnhanceRequestSchema } from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';

export const maxDuration = 60;

export async function POST(req: Request) {
  const [ctx, rawJsonResult] = await Promise.all([
    requireApiContext(req, { bucket: 'enhance' }),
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

  const parsed = EnhanceRequestSchema.safeParse(rawJsonResult.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid prompt payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const result = await enhancePromptWithOrchestrator({
    promptText: parsed.data.prompt,
    orchestratorModelId: parsed.data.orchestratorModelId,
    fallbackModelId: parsed.data.fallbackModelId,
    userId: ctx.userId,
    abortSignal: req.signal,
    demoPreviewMode: parsed.data.demoPreviewMode,
  });

  if (!result.ok) {
    const code = result.errorCode ?? 'UPSTREAM_5XX';
    const status = code === 'KEY_MISSING' ? 400 : code === 'TIMEOUT' ? 504 : 502;
    return jsonErrorResponse({
      code,
      message: result.errorMessage ?? 'Prompt enhancer unavailable.',
      retryable: code !== 'KEY_MISSING',
      status,
      requestId: ctx.requestId,
    });
  }

  return withRequestIdHeader(
    NextResponse.json({
      ok: true,
      enhancedPrompt: result.text,
      modelId: result.modelId,
      usedFallback: result.usedFallback,
      liveLlmUsed: result.liveLlmUsed,
      source: result.source ?? 'llm',
    }),
    ctx.requestId
  );
}
