import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { enhancePromptWithOrchestrator } from '@/lib/ai/orchestrator';
import { isSupabaseMockMode } from '@/lib/db/env';

const EnhanceRequestSchema = z.object({
  prompt: z.string().min(1).max(16000),
  orchestratorModelId: z.string().optional(),
  fallbackModelId: z.string().optional(),
});

export async function POST(req: Request) {
  const [{ userId }, rawJsonResult] = await Promise.all([
    auth(),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);

  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!rawJsonResult.ok) {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = EnhanceRequestSchema.safeParse(rawJsonResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid prompt payload', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const effectiveUserId = userId ?? 'local-dev-user';
  const result = await enhancePromptWithOrchestrator({
    promptText: parsed.data.prompt,
    orchestratorModelId: parsed.data.orchestratorModelId,
    fallbackModelId: parsed.data.fallbackModelId,
    userId: effectiveUserId,
    abortSignal: req.signal,
  });

  return NextResponse.json({
    ok: true,
    enhancedPrompt: result.text,
    modelId: result.modelId,
    usedFallback: result.usedFallback,
    liveLlmUsed: result.liveLlmUsed,
  });
}
