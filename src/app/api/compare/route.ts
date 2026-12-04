import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { formatHandoffSystemPrompt } from '@/lib/ai/handoff';
import { formatRagSystemContext, retrieveThreadRagContext } from '@/lib/ai/rag';
import { DEFAULT_COMPARE_MODELS, DEFAULT_MODEL_ID } from '@/lib/ai/registry';
import {
  resolveOrchestratorExecution,
  runOrchestratorJson,
} from '@/lib/ai/orchestrator';
import { streamWithFallback } from '@/lib/ai/router';
import {
  formatCitationsSystemContext,
  searchWebWithTavily,
} from '@/lib/ai/tavily';
import { isSupabaseMockMode } from '@/lib/db/env';
import { ensureThreadExists, saveThreadMessage } from '@/lib/db/queries';
import { checkRateLimitAsync, recordTokenUsage } from '@/lib/security/rate-limit';
import { scrubSensitiveString } from '@/lib/security/sentry-scrub';
import { recordModelCallTrace } from '@/lib/telemetry/tracer';
import type {
  AttachmentRef,
  CitationRef,
  CompareSSEEvent,
  TokenUsage,
} from '@/types/ai';

const COMPARE_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const AttachmentSchema = z.object({
  name: z.string(),
  type: z.string(),
  storagePath: z.string(),
  size: z.number(),
  kind: z.enum(['image', 'document']).optional(),
  dataUrl: z
    .string()
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i)
    .optional(),
  chunkCount: z.number().optional(),
});

const CompareRequestSchema = z.object({
  threadId: z.string().min(1).optional(),
  workspaceId: z.string().optional(),
  models: z
    .array(z.string().min(1))
    .min(1)
    .max(4)
    .default(DEFAULT_COMPARE_MODELS),
  compareGroupId: z.string().optional(),
  synthesize: z.boolean().default(false),
  judge: z.boolean().default(false),
  judgeCriteria: z.string().optional(),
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
  demoPreviewMode: z.boolean().optional(),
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
  const limit = await checkRateLimitAsync(`${effectiveUserId}:compare`);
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

  if (
    !isSupabaseMockMode() &&
    body.threadId &&
    !COMPARE_UUID_REGEX.test(body.threadId)
  ) {
    return NextResponse.json(
      { error: 'Invalid threadId format.' },
      { status: 400 }
    );
  }

  const compareGroupId = body.compareGroupId ?? crypto.randomUUID();
  const resolvedThreadKey = body.threadId ?? crypto.randomUUID();

  // Judge Mode: score competing responses against user criteria with reasoning
  if (body.judge) {
    const columns = body.columnResponses ?? [];
    if (columns.length < 2) {
      return NextResponse.json(
        { error: 'At least 2 column responses are required to judge.' },
        { status: 400 }
      );
    }

    const criteria =
      body.judgeCriteria?.trim() ||
      'Technical accuracy, clarity, completeness, and actionability';
    const JudgeSchema = z.object({
      winnerModelId: z.string(),
      summary: z.string(),
      scores: z.array(
        z.object({
          modelId: z.string(),
          score: z.number().min(0).max(10),
          reasoning: z.string(),
        })
      ),
    });

    const userQuestion =
      [...body.messages].reverse().find((m) => m.role === 'user')?.content ??
      'Evaluate the competing responses.';
    const judgePrompt = [
      `Evaluation Criteria: ${criteria}`,
      `Original Prompt: ${userQuestion.slice(0, 1200)}`,
      '',
      ...columns.map(
        (col, idx) =>
          `### Candidate ${idx + 1} (${col.modelId})\n${col.content.slice(0, 4000)}`
      ),
    ].join('\n\n');

    const liveJudge = await runOrchestratorJson({
      orchestratorModelId:
        body.synthesizerModelId ?? body.orchestratorModelId ?? undefined,
      fallbackModelId: body.models[0] ?? DEFAULT_MODEL_ID,
      userId: effectiveUserId,
      systemPrompt:
        'You are an impartial AI benchmark judge. Score each candidate 0-10 strictly against the evaluation criteria and return ONLY valid JSON: {"winnerModelId":"exact modelId","summary":"1-2 sentence verdict","scores":[{"modelId":"exact modelId","score":8.5,"reasoning":"concise 1-sentence reason"}]}.',
      prompt: judgePrompt,
      schema: JudgeSchema,
      maxOutputTokens: 700,
      temperature: 0.1,
      abortSignal: req.signal,
    });

    if (liveJudge) {
      return NextResponse.json({
        ok: true,
        compareGroupId,
        judgeResult: {
          ...liveJudge.data,
          criteria,
          evaluatedBy: liveJudge.modelId,
        },
      });
    }

    // Deterministic structural fallback when running offline/mocked without API key
    const fallbackScores = columns.map((col) => {
      const lengthScore = Math.min(4.5, col.content.length / 260);
      const structureScore =
        (/\n[-*] |\n1\. /.test(col.content) ? 2 : 0.8) +
        (/```/.test(col.content) ? 1.5 : 0.4) +
        (col.content.includes('\n\n') ? 1.5 : 0.5);
      const rawScore = Number(Math.min(9.8, Math.max(5.0, lengthScore + structureScore)).toFixed(1));
      return {
        modelId: col.modelId,
        score: rawScore,
        reasoning: `Evaluated structure, formatting depth, and detail (${col.content.length} chars) against criteria: ${criteria}.`,
      };
    });
    const best = [...fallbackScores].sort((a, b) => b.score - a.score)[0];

    return NextResponse.json({
      ok: true,
      compareGroupId,
      judgeResult: {
        winnerModelId: best?.modelId ?? columns[0].modelId,
        summary: `Highest rubric score (${best?.score ?? 8.0}/10) for ${criteria}.`,
        criteria,
        evaluatedBy: 'deterministic-judge',
        scores: fallbackScores,
      },
    });
  }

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
  const uniqueModels = Array.from(new Set(body.models)).slice(0, 4);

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
          uniqueModels.map(async (requestedModelId, colIdx) => {
            const columnId = `col-${colIdx}-${requestedModelId}`;
            const startedAt = Date.now();
            let accumulatedText = '';
            try {
              const result = await streamWithFallback({
                requestedModelId,
                userId: effectiveUserId,
                systemPrompt,
                messages: body.messages,
                attachments,
                tavilyEnabled: shouldWebSearch,
                temperature: body.modelParams?.temperature,
                maxOutputTokens: body.modelParams?.maxOutputTokens,
                topP: body.modelParams?.topP,
                abortSignal: req.signal,
                demoPreviewMode: body.demoPreviewMode,
              });

              emit({
                type: 'column-meta',
                columnId,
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
                  columnId,
                  modelId: requestedModelId,
                  text: delta,
                });
              }

              if (!req.signal.aborted) {
                const usage: TokenUsage = await result.getUsage();
                const totalTokens = usage.promptTokens + usage.completionTokens;
                recordTokenUsage(effectiveUserId, totalTokens);

                const latencyMs = Date.now() - startedAt;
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
                    latencyMs,
                    costUsd: usage.estimatedCostUsd,
                    status: 'complete',
                  }).catch((err) => {
                    console.error('Compare column persistence failed:', err);
                  })
                );

                emit({
                  type: 'column-usage',
                  columnId,
                  modelId: requestedModelId,
                  usage,
                  tokens: totalTokens,
                  costUsd: usage.estimatedCostUsd,
                });
                emit({
                  type: 'column-done',
                  columnId,
                  modelId: requestedModelId,
                  fallbackUsed: result.fallbackUsed,
                  latencyMs,
                  tokens: totalTokens,
                  costUsd: usage.estimatedCostUsd,
                });
                recordModelCallTrace({
                  userId: effectiveUserId,
                  threadId: thread.id,
                  policy: 'compare',
                  requestedModelId,
                  selectedModelId: result.modelId,
                  provider: result.provider,
                  reason: result.fallbackReason ?? null,
                  latencyMs,
                  inputTokens: usage.promptTokens,
                  outputTokens: usage.completionTokens,
                  estimatedCostUsd: usage.estimatedCostUsd,
                  status: 'ok',
                });
              }
            } catch (err) {
              if (!req.signal.aborted) {
                const safeErrMessage = scrubSensitiveString(
                  err instanceof Error ? err.message : 'Column stream failed'
                );
                recordModelCallTrace({
                  userId: effectiveUserId,
                  threadId: thread.id,
                  policy: 'compare',
                  requestedModelId,
                  selectedModelId: requestedModelId,
                  latencyMs: Date.now() - startedAt,
                  inputTokens: 0,
                  outputTokens: 0,
                  estimatedCostUsd: 0,
                  status: 'error',
                  errorMessage: safeErrMessage,
                });
                emit({
                  type: 'column-error',
                  columnId,
                  modelId: requestedModelId,
                  message: safeErrMessage,
                  error: safeErrMessage,
                });
              }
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
