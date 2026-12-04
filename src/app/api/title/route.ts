import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { generateThreadTitleWithOrchestrator } from '@/lib/ai/orchestrator';
import { isSupabaseMockMode } from '@/lib/db/env';
import { updateUserThread } from '@/lib/db/queries';

const TitleRequestSchema = z.object({
  threadId: z.string().min(1),
  userMessage: z.string().min(1).max(4000),
  assistantMessage: z.string().max(4000).optional(),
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

  const parsed = TitleRequestSchema.safeParse(rawJsonResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid title payload', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const effectiveUserId = userId ?? 'local-dev-user';
  const result = await generateThreadTitleWithOrchestrator({
    userMessage: parsed.data.userMessage,
    assistantMessage: parsed.data.assistantMessage,
    orchestratorModelId: parsed.data.orchestratorModelId,
    fallbackModelId: parsed.data.fallbackModelId,
    userId: effectiveUserId,
    abortSignal: req.signal,
  });

  try {
    await updateUserThread({
      userId: effectiveUserId,
      threadId: parsed.data.threadId,
      title: result.text,
    });
  } catch (err) {
    console.warn('Auto-title thread update soft-failed:', err);
  }

  return NextResponse.json({
    ok: true,
    threadId: parsed.data.threadId,
    title: result.text,
    modelId: result.modelId,
    liveLlmUsed: result.liveLlmUsed,
  });
}
