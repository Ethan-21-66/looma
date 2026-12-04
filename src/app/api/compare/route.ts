import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { formatHandoffSystemPrompt } from '@/lib/ai/handoff';
import { formatRagSystemContext, retrieveThreadRagContext } from '@/lib/ai/rag';
import { DEFAULT_COMPARE_MODELS, DEFAULT_MODEL_ID } from '@/lib/ai/registry';
import { resolveOrchestratorExecution } from '@/lib/ai/orchestrator';
import { streamWithFallback } from '@/lib/ai/router';
import {
  formatCitationsSystemContext,
  searchWebWithTavily,
} from '@/lib/ai/tavily';
import { isSupabaseMockMode } from '@/lib/db/env';
import { ensureThreadExists, saveThreadMessage } from '@/lib/db/queries';
import { checkRateLimit, recordTokenUsage } from '@/lib/security/rate-limit';
import type {
  AttachmentRef,
  CitationRef,
  CompareSSEEvent,
  TokenUsage,
} from '@/types/ai';

const AttachmentSchema = z.object({
  name: z.string(),
  type: z.string(),
  storagePath: z.string(),
  size: z.number(),
  kind: z.enum(['image', 'document']).optional(),
  dataUrl: z.string().optional(),
  chunkCount: z.number().optional(),
});

const CompareRequestSchema = z.object({
  threadId: z.string().min(1).optional(),
  workspaceId: z.string().optional(),
  models: z
    .array(z.string().min(1))
    .min(2)
    .max(3)
    .default(DEFAULT_COMPARE_MODELS),
  compareGroupId: z.string().optional(),
  synthesize: z.boolean().default(false),
  synthesizerModelId: z.string().optional(),
  orchestratorModelId: z.string().optional(),
  columnResponses: z
    .array(
      z.object({
        modelId: z.string(),
        content: z.string(),
      })
    )
    .optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'system']),
        content: z.string().min(1),
      })
    )
    .default([]),
  attachments: z.array(AttachmentSchema).default([]),
  tavilyEnabled: z.boolean().default(false),
  handoffSummary: z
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
  systemPrompt: z.string().optional(),
  threadSystemPrompt: z.string().optional(),
  pinnedContexts: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        content: z.string(),
      })
    )
    .default([]),
  modelParams: z
    .object({
      temperature: z.number().min(0).max(2).optional(),
      maxOutputTokens: z.number().int().min(128).max(65536).optional(),
      topP: z.number().min(0.05).max(1).optional(),
    })
    .optional(),
});

function formatCompareFrame(event: CompareSSEEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(req: Request) {
  const [{ userId }, rawJsonResult] = await Promise.all([
    auth(),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch((err: unknown) => ({ ok: false as const, err })),
  ]);

  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const effectiveUserId = userId ?? 'local-dev-user';
  const limit = checkRateLimit(effectiveUserId);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: 'Rate limit exceeded. Please wait before running Split Compare.',
        retryAfterSeconds: limit.retryAfterSeconds,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      }
    );
  }

  if (!rawJsonResult.ok) {
    return NextResponse.json(
      {
        error: 'Invalid compare request payload',
        details:
          rawJsonResult.err instanceof Error
            ? rawJsonResult.err.message
            : 'Invalid JSON body',
      },
      { status: 400 }
    );
  }

  let body: z.infer<typeof CompareRequestSchema>;
  try {
    body = CompareRequestSchema.parse(rawJsonResult.data);
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid compare request payload',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  const compareGroupId = body.compareGroupId ?? crypto.randomUUID();
  const resolvedThreadKey = body.threadId ?? crypto.randomUUID();

  // Synthesis Mode: merge parallel column answers into one canonical response
  if (body.synthesize) {
    const columns = body.columnResponses ?? [];
    if (columns.length < 2) {
      return NextResponse.json(
        { error: 'At least 2 column responses are required to synthesize.' },
        { status: 400 }
      );
    }

    const synthesisPrompt = [
      'Synthesize the best possible unified answer from these competing model responses.',
      'Highlight strong consensus points, resolve contradictions explicitly, and provide a clear final recommendation.',
      ...columns.map(
        (col, idx) => `### Response ${idx + 1} (${col.modelId})\n${col.content}`
      ),
    ].join('\n\n');

    const orchestratorTarget =
      body.synthesizerModelId ?? body.orchestratorModelId ?? undefined;
    const resolvedSynth = await resolveOrchestratorExecution({
      orchestratorModelId: orchestratorTarget,
      fallbackModelId: body.models[0] ?? DEFAULT_MODEL_ID,
      userId: effectiveUserId,
    });
    const effectiveSynthesizerId =
      resolvedSynth?.modelDef.id ?? orchestratorTarget ?? DEFAULT_MODEL_ID;

    const [thread, streamResult] = await Promise.all([
      ensureThreadExists({
        threadId: resolvedThreadKey,
        userId: effectiveUserId,
        workspaceId: body.workspaceId ?? null,
        activeModel: effectiveSynthesizerId,
        mode: 'compare',
      }),
      streamWithFallback({
        requestedModelId: effectiveSynthesizerId,
        orchestratorModelId: body.orchestratorModelId,
        userId: effectiveUserId,
        systemPrompt:
          'You are Looma Synthesis Engine. Produce a crisp, high-signal synthesis combining the strongest insights from each model.',
        messages: [{ role: 'user', content: synthesisPrompt }],
        abortSignal: req.signal,
      }),
    ]);

    let mergedContent = '';
    for await (const delta of streamResult.textStream) {
      if (req.signal.aborted) break;
      mergedContent += delta;
    }
    const usage = await streamResult.getUsage();
    recordTokenUsage(
      effectiveUserId,
      usage.promptTokens + usage.completionTokens
    );

    const saved = await saveThreadMessage({
      threadId: thread.id,
      userId: effectiveUserId,
      role: 'assistant',
      content: mergedContent,
      modelId: streamResult.modelId,
      compareGroupId,
      isSynthesized: true,
      tokenUsage: usage,
    });

    return NextResponse.json({
      ok: true,
      threadId: thread.id,
      compareGroupId,
      message: {
        id: saved.id,
        modelId: streamResult.modelId,
        content: mergedContent,
        isSynthesized: true,
        tokenUsage: usage,
      },
    });
  }

  // Parallel Split-Compare Streaming Mode
  if (body.messages.length === 0) {
    return NextResponse.json(
      { error: 'At least one message is required for compare mode.' },
      { status: 400 }
    );
  }

  const lastUserMessage = [...body.messages]
    .reverse()
    .find((m) => m.role === 'user');
  const attachments: AttachmentRef[] = body.attachments;
  const userQuery = lastUserMessage?.content ?? '';
  const shouldWebSearch =
    body.tavilyEnabled || userQuery.trim().startsWith('/search');

  const encoder = new TextEncoder();
  const uniqueModels = Array.from(new Set(body.models)).slice(0, 3);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: CompareSSEEvent) => {
        if (req.signal.aborted) return;
        controller.enqueue(encoder.encode(formatCompareFrame(event)));
      };

      let userSavePromise: Promise<unknown> = Promise.resolve();
      const columnSavePromises: Array<Promise<unknown>> = [];

      try {
        // Immediate byte-0 ping for sub-50ms TTFB
        controller.enqueue(encoder.encode(': ping\n\n'));

        const [thread, ragMatches, searchResult] = await Promise.all([
          ensureThreadExists({
            threadId: resolvedThreadKey,
            userId: effectiveUserId,
            workspaceId: body.workspaceId ?? null,
            activeModel: body.models[0] ?? DEFAULT_MODEL_ID,
            mode: 'compare',
            title: lastUserMessage?.content.slice(0, 60) || 'Split Compare',
          }),
          userQuery
            ? retrieveThreadRagContext({
                threadId: resolvedThreadKey,
                userId: effectiveUserId,
                query: userQuery,
              })
            : Promise.resolve([]),
          shouldWebSearch && userQuery
            ? searchWebWithTavily({
                query: userQuery.replace(/^\/search\s*/i, ''),
                userId: effectiveUserId,
              })
            : Promise.resolve(null),
        ]);

        if (req.signal.aborted) {
          return;
        }

        if (lastUserMessage) {
          userSavePromise = saveThreadMessage({
            threadId: thread.id,
            userId: effectiveUserId,
            role: 'user',
            content: lastUserMessage.content,
            compareGroupId,
            attachments,
          }).catch((err) => {
            console.error('Background compare user message save failed:', err);
          });
        }

        const citations: CitationRef[] = searchResult?.citations ?? [];
        const pinnedContextBlock =
          body.pinnedContexts.length > 0
            ? [
                '<pinned_context>',
                ...body.pinnedContexts.map(
                  (pin) => `### ${pin.title}\n${pin.content}`
                ),
                '</pinned_context>',
              ].join('\n\n')
            : '';
        const combinedBaseInstructions = [
          body.systemPrompt?.trim(),
          body.threadSystemPrompt?.trim(),
        ]
          .filter(Boolean)
          .join('\n\n');
        const systemPrompt = [
          formatHandoffSystemPrompt(
            body.handoffSummary ?? null,
            combinedBaseInstructions || undefined
          ),
          pinnedContextBlock,
          formatRagSystemContext(ragMatches),
          formatCitationsSystemContext(citations),
        ]
          .filter(Boolean)
          .join('\n\n');

        if (citations.length > 0) {
          emit({ type: 'citations', citations });
        }

        await Promise.allSettled(
          uniqueModels.map(async (requestedModelId) => {
            let accumulatedText = '';
            try {
              const result = await streamWithFallback({
                requestedModelId,
                userId: effectiveUserId,
                systemPrompt,
                messages: body.messages,
                attachments,
                temperature: body.modelParams?.temperature,
                maxOutputTokens: body.modelParams?.maxOutputTokens,
                topP: body.modelParams?.topP,
                abortSignal: req.signal,
              });

              emit({
                type: 'column-meta',
                threadId: thread.id,
                compareGroupId,
                modelId: requestedModelId,
                requestedModelId: result.requestedModelId,
                fallbackUsed: result.fallbackUsed,
                fallbackReason: result.fallbackReason,
                keySource: result.keySource,
              });

              for await (const delta of result.textStream) {
                if (req.signal.aborted) break;
                accumulatedText += delta;
                emit({
                  type: 'column-delta',
                  modelId: requestedModelId,
                  text: delta,
                });
              }

              if (!req.signal.aborted) {
                const usage: TokenUsage = await result.getUsage();
                recordTokenUsage(
                  effectiveUserId,
                  usage.promptTokens + usage.completionTokens
                );

                columnSavePromises.push(
                  saveThreadMessage({
                    threadId: thread.id,
                    userId: effectiveUserId,
                    role: 'assistant',
                    content: accumulatedText,
                    modelId: result.modelId,
                    compareGroupId,
                    citations,
                    tokenUsage: usage,
                  }).catch((err) => {
                    console.error('Compare column persistence failed:', err);
                  })
                );

                emit({
                  type: 'column-usage',
                  modelId: requestedModelId,
                  usage,
                });
                emit({
                  type: 'column-done',
                  modelId: requestedModelId,
                  fallbackUsed: result.fallbackUsed,
                });
              }
            } catch (err) {
              emit({
                type: 'column-error',
                modelId: requestedModelId,
                message:
                  err instanceof Error ? err.message : 'Column stream failed',
              });
            }
          })
        );

        await Promise.all([userSavePromise, ...columnSavePromises]);

        emit({
          type: 'done',
          threadId: thread.id,
          compareGroupId,
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
