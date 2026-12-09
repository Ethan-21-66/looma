import { NextResponse } from 'next/server';
import { z } from 'zod';
import { formatHandoffSystemPrompt } from '@/lib/ai/handoff';
import { formatRagSystemContext, retrieveThreadRagContext } from '@/lib/ai/rag';
import { DEFAULT_MODEL_ID } from '@/lib/ai/registry';
import {
  resolveOrchestratorExecution,
  runOrchestratorJson,
} from '@/lib/ai/orchestrator';
import { streamWithFallback } from '@/lib/ai/router';
import {
  formatCitationsSystemContext,
  searchWebWithTavily,
} from '@/lib/ai/tavily';
import { requireApiContext } from '@/lib/api/auth-guard';
import {
  CompareRequestSchema,
  type CompareRequestPayload,
} from '@/lib/api/contracts';
import {
  jsonErrorResponse,
  normalizeProviderError,
  withRequestIdHeader,
} from '@/lib/api/errors';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  checkUserBudgetLimit,
  ensureThreadExists,
  getThreadContextSnapshot,
  getUserProfilePreferences,
  saveArenaEval,
  saveThreadMessage,
} from '@/lib/db/queries';
import {
  acquireStreamSlot,
  recordTokenUsage,
  releaseStreamSlot,
} from '@/lib/security/rate-limit';
import { logger } from '@/lib/telemetry/logger';
import { recordModelCallTrace, scheduleAfter } from '@/lib/telemetry/tracer';
import type {
  AttachmentRef,
  CitationRef,
  CompareSSEEvent,
  TokenUsage,
} from '@/types/ai';

// Next.js 16 `cacheComponents: true` disallows `runtime`/`dynamic` exports while keeping `maxDuration`
export const maxDuration = 60;

const COMPARE_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SSE_KEEPALIVE_INTERVAL_MS = 15_000;

function formatCompareFrame(event: CompareSSEEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(req: Request) {
  const [ctx, rawJsonResult] = await Promise.all([
    requireApiContext(req, { bucket: 'compare' }),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch((err: unknown) => ({ ok: false as const, err })),
  ]);

  if (!ctx.ok) {
    return ctx.response;
  }

  const effectiveUserId = ctx.userId;
  const requestId = ctx.requestId;

  if (!rawJsonResult.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message:
        rawJsonResult.err instanceof Error
          ? `Invalid compare request payload: ${rawJsonResult.err.message}`
          : 'Invalid JSON body',
      retryable: false,
      status: 400,
      requestId,
    });
  }

  const parsedBody = CompareRequestSchema.safeParse(rawJsonResult.data);
  if (!parsedBody.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid compare request payload',
      retryable: false,
      status: 400,
      requestId,
    });
  }
  const body: CompareRequestPayload = parsedBody.data;

  if (
    !isSupabaseMockMode() &&
    body.threadId &&
    !COMPARE_UUID_REGEX.test(body.threadId)
  ) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid threadId format.',
      retryable: false,
      status: 400,
      requestId,
    });
  }

  const [profilePrefs, budgetStatus] = await Promise.all([
    getUserProfilePreferences(effectiveUserId),
    checkUserBudgetLimit(effectiveUserId),
  ]);

  if (!budgetStatus.allowed) {
    const capPeriod = budgetStatus.exceededPeriod === 'daily' ? 'Daily' : 'Monthly';
    const capVal =
      budgetStatus.exceededPeriod === 'daily'
        ? budgetStatus.dailyCapUsd
        : budgetStatus.monthlyCapUsd;
    const spentVal =
      budgetStatus.exceededPeriod === 'daily'
        ? budgetStatus.dailySpendUsd
        : budgetStatus.monthlySpendUsd;
    return jsonErrorResponse({
      code: 'QUOTA_EXCEEDED',
      message: `${capPeriod} budget cap ($${(capVal ?? 0).toFixed(2)}) reached ($${spentVal.toFixed(4)} spent). Adjust your budget cap in Settings -> Usage Dashboard.`,
      retryable: false,
      status: 429,
      requestId,
    });
  }

  const compareGroupId = body.compareGroupId ?? crypto.randomUUID();
  const resolvedThreadKey = body.threadId ?? crypto.randomUUID();
  const isPrivacyMode = Boolean(profilePrefs.privacyMode);

  // Judge Mode: score competing responses against user criteria with reasoning
  if (body.judge) {
    const columns = body.columnResponses ?? [];
    if (columns.length < 2) {
      return jsonErrorResponse({
        code: 'VALIDATION',
        message: 'At least 2 column responses are required to judge.',
        retryable: false,
        status: 400,
        requestId,
      });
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
      scheduleAfter(async () => {
        try {
          await saveArenaEval({
            userId: effectiveUserId,
            threadId: resolvedThreadKey,
            compareGroupId,
            winnerModel: liveJudge.data.winnerModelId,
            judgeModel: liveJudge.modelId,
            judgeScores: liveJudge.data.scores,
            notes: liveJudge.data.summary,
            models: columns.map((c) => c.modelId),
          });
        } catch {
          // Non-critical eval persistence inside after() must remain non-fatal
        }
      });

      return withRequestIdHeader(
        NextResponse.json({
          ok: true,
          compareGroupId,
          persistedEval: true,
          judgeResult: {
            ...liveJudge.data,
            criteria,
            evaluatedBy: liveJudge.modelId,
          },
        }),
        requestId
      );
    }

    if (!body.demoPreviewMode) {
      const hasOrchKey = await resolveOrchestratorExecution({
        orchestratorModelId:
          body.synthesizerModelId ?? body.orchestratorModelId ?? undefined,
        fallbackModelId: body.models[0] ?? DEFAULT_MODEL_ID,
        userId: effectiveUserId,
      });
      return jsonErrorResponse({
        code: hasOrchKey ? 'UPSTREAM_5XX' : 'KEY_MISSING',
        message: hasOrchKey
          ? 'AI Judge evaluation failed upstream. Try again or enable Demo Preview Mode.'
          : 'No API key configured to run AI Judge. Add an API key in Settings or enable Demo Preview Mode.',
        retryable: Boolean(hasOrchKey),
        status: hasOrchKey ? 502 : 400,
        requestId,
      });
    }

    // Explicit Demo Preview Mode structural rubric evaluation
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
        reasoning: `Demo Preview rubric estimate (${col.content.length} chars) against criteria: ${criteria}.`,
      };
    });
    const best = [...fallbackScores].sort((a, b) => b.score - a.score)[0];

    return withRequestIdHeader(
      NextResponse.json({
        ok: true,
        compareGroupId,
        judgeResult: {
          winnerModelId: best?.modelId ?? columns[0].modelId,
          summary: `Demo Preview rubric score (${best?.score ?? 8.0}/10) for ${criteria}.`,
          criteria,
          evaluatedBy: 'demo-preview-judge',
          scores: fallbackScores,
        },
      }),
      requestId
    );
  }

  // Synthesis Mode: merge parallel column answers into one canonical response
  if (body.synthesize) {
    const columns = body.columnResponses ?? [];
    if (columns.length < 2) {
      return jsonErrorResponse({
        code: 'VALIDATION',
        message: 'At least 2 column responses are required to synthesize.',
        retryable: false,
        status: 400,
        requestId,
      });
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

    if (body.stream) {
      const encoder = new TextEncoder();
      const synthStream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const emitSynth = (event: CompareSSEEvent) => {
            if (req.signal.aborted) return;
            try {
              controller.enqueue(encoder.encode(formatCompareFrame(event)));
            } catch {
              // Stream already closed
            }
          };
          const synthStartedAt = Date.now();
          const synthMessageId = crypto.randomUUID();
          let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
          try {
            keepAliveTimer = setInterval(() => {
              if (req.signal.aborted) return;
              try {
                controller.enqueue(encoder.encode(': ping\n\n'));
              } catch {
                // Stream closed
              }
            }, SSE_KEEPALIVE_INTERVAL_MS);

            const [thread, streamResult] = await Promise.all([
              isPrivacyMode
                ? Promise.resolve({ id: resolvedThreadKey })
                : ensureThreadExists({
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
                demoPreviewMode: body.demoPreviewMode,
              }),
            ]);

            emitSynth({
              type: 'synthesize-meta',
              threadId: thread.id,
              compareGroupId,
              modelId: streamResult.modelId,
              messageId: synthMessageId,
            });

            let mergedContent = '';
            for await (const delta of streamResult.textStream) {
              if (req.signal.aborted) break;
              mergedContent += delta;
              emitSynth({ type: 'synthesize-delta', text: delta });
            }

            if (!req.signal.aborted) {
              const usage = await streamResult.getUsage();
              recordTokenUsage(
                effectiveUserId,
                usage.promptTokens + usage.completionTokens
              );
              if (!isPrivacyMode) {
                await saveThreadMessage({
                  id: synthMessageId,
                  threadId: thread.id,
                  userId: effectiveUserId,
                  role: 'assistant',
                  content: mergedContent,
                  modelId: streamResult.modelId,
                  compareGroupId,
                  isSynthesized: true,
                  tokenUsage: usage,
                });
              }
              recordModelCallTrace({
                userId: effectiveUserId,
                threadId: thread.id,
                policy: 'synthesize',
                requestedModelId: effectiveSynthesizerId,
                selectedModelId: streamResult.modelId,
                provider: streamResult.provider,
                reason: streamResult.fallbackReason ?? 'compare synthesis',
                latencyMs: Date.now() - synthStartedAt,
                inputTokens: usage.promptTokens,
                outputTokens: usage.completionTokens,
                cachedTokens: usage.cachedTokens,
                reasoningTokens: usage.reasoningTokens,
                estimatedCostUsd: usage.estimatedCostUsd,
                fallbackUsed: streamResult.fallbackUsed,
                requestId,
                privacyMode: profilePrefs.privacyMode,
                status: 'ok',
              });
              emitSynth({
                type: 'synthesize-done',
                threadId: thread.id,
                compareGroupId,
                messageId: synthMessageId,
                modelId: streamResult.modelId,
                tokenUsage: usage,
              });
            }
          } catch (err) {
            const normalized = normalizeProviderError(err, {
              requestId,
              fallbackCode: 'UPSTREAM_5XX',
            });
            emitSynth({
              type: 'synthesize-error',
              code: normalized.code,
              message: normalized.message,
            });
          } finally {
            if (keepAliveTimer) clearInterval(keepAliveTimer);
            try {
              controller.close();
            } catch {
              // Stream already closed
            }
          }
        },
      });

      return new Response(synthStream, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
          'x-request-id': requestId,
        },
      });
    }

    const synthStartedAt = Date.now();
    try {
      const [thread, streamResult] = await Promise.all([
        isPrivacyMode
          ? Promise.resolve({ id: resolvedThreadKey })
          : ensureThreadExists({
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
          demoPreviewMode: body.demoPreviewMode,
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

      const savedId = crypto.randomUUID();
      if (!isPrivacyMode) {
        await saveThreadMessage({
          id: savedId,
          threadId: thread.id,
          userId: effectiveUserId,
          role: 'assistant',
          content: mergedContent,
          modelId: streamResult.modelId,
          compareGroupId,
          isSynthesized: true,
          tokenUsage: usage,
        });
      }

      recordModelCallTrace({
        userId: effectiveUserId,
        threadId: thread.id,
        policy: 'synthesize',
        requestedModelId: effectiveSynthesizerId,
        selectedModelId: streamResult.modelId,
        provider: streamResult.provider,
        reason: streamResult.fallbackReason ?? 'compare synthesis',
        latencyMs: Date.now() - synthStartedAt,
        inputTokens: usage.promptTokens,
        outputTokens: usage.completionTokens,
        cachedTokens: usage.cachedTokens,
        reasoningTokens: usage.reasoningTokens,
        estimatedCostUsd: usage.estimatedCostUsd,
        fallbackUsed: streamResult.fallbackUsed,
        requestId,
        privacyMode: profilePrefs.privacyMode,
        status: 'ok',
      });

      return withRequestIdHeader(
        NextResponse.json({
          ok: true,
          threadId: thread.id,
          compareGroupId,
          message: {
            id: savedId,
            modelId: streamResult.modelId,
            content: mergedContent,
            isSynthesized: true,
            tokenUsage: usage,
          },
        }),
        requestId
      );
    } catch (err) {
      const normalized = normalizeProviderError(err, {
        requestId,
        fallbackCode: 'UPSTREAM_5XX',
      });
      return jsonErrorResponse(normalized);
    }
  }

  // Parallel Split-Compare Streaming Mode
  if (body.messages.length === 0) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'At least one message is required for compare mode.',
      retryable: false,
      status: 400,
      requestId,
    });
  }

  const streamSlot = await acquireStreamSlot(effectiveUserId);
  if (!streamSlot.allowed) {
    return jsonErrorResponse(
      {
        code: 'RATE_LIMITED',
        message: `Maximum concurrent streams reached (${streamSlot.limit}). Please wait for an active stream to finish.`,
        retryable: true,
        status: 429,
        requestId,
      },
      { 'Retry-After': String(streamSlot.retryAfterSeconds) }
    );
  }
  const streamLeaseId = streamSlot.leaseId;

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
        try {
          controller.enqueue(encoder.encode(formatCompareFrame(event)));
        } catch {
          // Stream already closed
        }
      };

      let userSavePromise: Promise<unknown> = Promise.resolve();
      const columnSavePromises: Array<Promise<unknown>> = [];
      let keepAliveTimer: ReturnType<typeof setInterval> | null = null;

      try {
        keepAliveTimer = setInterval(() => {
          if (req.signal.aborted) return;
          try {
            controller.enqueue(encoder.encode(': ping\n\n'));
          } catch {
            // Stream closed
          }
        }, SSE_KEEPALIVE_INTERVAL_MS);

        // Immediate byte-0 ping for sub-50ms TTFB
        controller.enqueue(encoder.encode(': ping\n\n'));

        const [threadSnapshot, thread, ragMatches, searchResult] = await Promise.all([
          getThreadContextSnapshot(resolvedThreadKey, effectiveUserId),
          isPrivacyMode
            ? Promise.resolve({ id: resolvedThreadKey })
            : ensureThreadExists({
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
                demoPreviewMode: body.demoPreviewMode,
              })
            : Promise.resolve(null),
        ]);

        if (req.signal.aborted) {
          return;
        }

        if (lastUserMessage && !isPrivacyMode) {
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

        const effectivePinnedContexts =
          body.pinnedContexts.length > 0
            ? body.pinnedContexts
            : Array.isArray(threadSnapshot?.pinned_context)
              ? (threadSnapshot.pinned_context as Array<{
                  title?: string;
                  content?: string;
                }>)
                  .filter(
                    (p) =>
                      typeof p?.title === 'string' &&
                      typeof p?.content === 'string'
                  )
                  .map((p) => ({
                    title: p.title as string,
                    content: p.content as string,
                  }))
              : [];

        const citations: CitationRef[] = searchResult?.citations ?? [];
        const pinnedContextBlock =
          effectivePinnedContexts.length > 0
            ? [
                '<pinned_context>',
                ...effectivePinnedContexts.map(
                  (pin) => `### ${pin.title}\n${pin.content}`
                ),
                '</pinned_context>',
              ].join('\n\n')
            : '';
        const combinedBaseInstructions = [
          body.systemPrompt?.trim(),
          body.threadSystemPrompt?.trim() ||
            (typeof threadSnapshot?.system_prompt === 'string'
              ? threadSnapshot.system_prompt.trim()
              : ''),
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
                resolvedModelId: result.modelId,
                requestedModelId: result.requestedModelId,
                fallbackUsed: result.fallbackUsed,
                fallbackReason: result.fallbackReason,
                keySource: result.keySource,
              });

              let firstDeltaAt: number | null = null;
              for await (const delta of result.textStream) {
                if (req.signal.aborted) break;
                if (firstDeltaAt === null && delta.length > 0) {
                  firstDeltaAt = Date.now();
                }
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
                if (!isPrivacyMode) {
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
                }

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
                  resolvedModelId: result.modelId,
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
                  ttftMs: firstDeltaAt ? firstDeltaAt - startedAt : latencyMs,
                  latencyMs,
                  inputTokens: usage.promptTokens,
                  outputTokens: usage.completionTokens,
                  cachedTokens: usage.cachedTokens,
                  reasoningTokens: usage.reasoningTokens,
                  estimatedCostUsd: usage.estimatedCostUsd,
                  fallbackUsed: result.fallbackUsed,
                  requestId,
                  privacyMode: profilePrefs.privacyMode,
                  status: 'ok',
                });
              }
            } catch (err) {
              if (!req.signal.aborted) {
                const normalizedErr = normalizeProviderError(err, {
                  requestId,
                  fallbackCode: 'UPSTREAM_5XX',
                });
                logger.warn('compare.column_error', {
                  requestId,
                  userId: effectiveUserId,
                  model: requestedModelId,
                  privacyMode: profilePrefs.privacyMode,
                  code: normalizedErr.code,
                });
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
                  requestId,
                  privacyMode: profilePrefs.privacyMode,
                  status: 'error',
                  errorMessage: normalizedErr.message,
                });
                emit({
                  type: 'column-error',
                  columnId,
                  modelId: requestedModelId,
                  message: normalizedErr.message,
                  error: normalizedErr.message,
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
        if (keepAliveTimer) {
          clearInterval(keepAliveTimer);
        }
        await releaseStreamSlot(effectiveUserId, streamLeaseId);
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
    async cancel() {
      await releaseStreamSlot(effectiveUserId, streamLeaseId);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'x-request-id': requestId,
    },
  });
}
