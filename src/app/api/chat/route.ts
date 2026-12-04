import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { formatHandoffSystemPrompt } from '@/lib/ai/handoff';
import { formatRagSystemContext, retrieveThreadRagContext } from '@/lib/ai/rag';
import {
  AUTO_ROUTE_MODEL_ID,
  DEFAULT_MODEL_ID,
  normalizeModelId,
  selectSmartRouteModel,
} from '@/lib/ai/registry';
import {
  MissingApiKeyError,
  prewarmUserProviderKeys,
  streamWithFallback,
} from '@/lib/ai/router';
import {
  formatCitationsSystemContext,
  searchWebWithTavily,
} from '@/lib/ai/tavily';
import { parseThinkingFromContent } from '@/lib/ai/thinking';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  ensureThreadExists,
  ensureUserBootstrap,
  getThreadContextSnapshot,
  saveThreadMessage,
  upsertStreamingMessage,
} from '@/lib/db/queries';
import { checkRateLimitAsync, recordTokenUsage } from '@/lib/security/rate-limit';
import { scrubSensitiveString } from '@/lib/security/sentry-scrub';
import { recordModelCallTrace } from '@/lib/telemetry/tracer';
import type {
  AttachmentRef,
  ChatSSEEvent,
  CitationRef,
  ToolCallRecord,
} from '@/types/ai';

const CHAT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STREAM_PERSIST_INTERVAL_MS = 1500;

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

const PinnedContextSchema = z.object({
  id: z.string(),
  title: z.string(),
  content: z.string(),
});

const ModelParamsSchema = z.object({
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(128).max(65536).optional(),
  topP: z.number().min(0.05).max(1).optional(),
});

const ChatRequestSchema = z.object({
  threadId: z.string().min(1).optional(),
  workspaceId: z.string().optional(),
  modelId: z.string().min(1).default(DEFAULT_MODEL_ID),
  routingPolicy: z
    .enum(['best_quality', 'fastest', 'cheapest', 'privacy_first'])
    .optional(),
  orchestratorModelId: z.string().optional(),
  parentMessageId: z.string().nullable().optional(),
  branchIndex: z.number().int().min(0).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'system']),
        content: z.string().min(1),
      })
    )
    .min(1),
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
  pinnedContexts: z.array(PinnedContextSchema).default([]),
  modelParams: ModelParamsSchema.optional(),
  demoPreviewMode: z.boolean().optional(),
  assistantMessageId: z.string().optional(),
});

function formatSseFrame(event: ChatSSEEvent): string {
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
  const limit = await checkRateLimitAsync(`${effectiveUserId}:chat`);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error:
          limit.reason === 'token_limit_exceeded'
            ? 'Token rate limit exceeded. Please wait before sending more messages.'
            : 'Too many requests. Please slow down.',
        code: limit.reason,
        retryAfterSeconds: limit.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(limit.retryAfterSeconds),
        },
      }
    );
  }

  if (!rawJsonResult.ok) {
    return NextResponse.json(
      {
        error: 'Invalid chat request payload',
        details:
          rawJsonResult.err instanceof Error
            ? rawJsonResult.err.message
            : 'Invalid JSON body',
      },
      { status: 400 }
    );
  }

  let parsedBody: z.infer<typeof ChatRequestSchema>;
  try {
    parsedBody = ChatRequestSchema.parse(rawJsonResult.data);
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid chat request payload',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  if (
    !isSupabaseMockMode() &&
    parsedBody.threadId &&
    !CHAT_UUID_REGEX.test(parsedBody.threadId)
  ) {
    return NextResponse.json(
      { error: 'Invalid threadId format.' },
      { status: 400 }
    );
  }

  const lastUserMessage = [...parsedBody.messages]
    .reverse()
    .find((m) => m.role === 'user');
  const attachments: AttachmentRef[] = parsedBody.attachments;
  const userQuery = lastUserMessage?.content ?? '';
  const shouldWebSearch =
    parsedBody.tavilyEnabled || userQuery.trim().startsWith('/search');
  const resolvedThreadKey = parsedBody.threadId ?? crypto.randomUUID();
  const encoder = new TextEncoder();

  const rawRequested = parsedBody.modelId.trim();
  const isAutoRequested =
    rawRequested === AUTO_ROUTE_MODEL_ID || rawRequested === 'auto-route';
  const initialSmartPick = isAutoRequested
    ? selectSmartRouteModel({
        promptText: userQuery,
        attachments,
        tavilyEnabled: shouldWebSearch,
        routingPolicy: parsedBody.routingPolicy,
      })
    : null;
  const initialResolvedModel = initialSmartPick
    ? initialSmartPick.modelId
    : normalizeModelId(rawRequested);
  const initialRoutingReason = initialSmartPick?.reason;

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let accumulatedText = '';
      let userSavePromise: Promise<unknown> = Promise.resolve();
      let persistInFlight: Promise<unknown> = Promise.resolve();
      const startedAt = Date.now();
      const assistantMessageId =
        parsedBody.assistantMessageId &&
        CHAT_UUID_REGEX.test(parsedBody.assistantMessageId)
          ? parsedBody.assistantMessageId
          : crypto.randomUUID();
      let resolvedModelId = initialResolvedModel;
      let resolvedProvider: string | undefined;
      let resolvedReason: string | undefined = initialRoutingReason;
      let citations: CitationRef[] = [];
      const toolCalls: ToolCallRecord[] = [];
      let lastPersistAt = startedAt;

      const upstreamAbort = new AbortController();
      const onClientAbort = () => {
        upstreamAbort.abort();
      };
      if (req.signal.aborted) {
        upstreamAbort.abort();
      } else {
        req.signal.addEventListener('abort', onClientAbort, { once: true });
      }

      const emit = (event: ChatSSEEvent) => {
        if (upstreamAbort.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(formatSseFrame(event)));
        } catch {
          // Stream already closed
        }
      };

      try {
        // Byte-0 immediate SSE metadata frame so client enters "Generating..." in <50ms
        emit({
          type: 'meta',
          threadId: resolvedThreadKey,
          modelId: initialResolvedModel,
          resolvedModel: initialResolvedModel,
          requestedModelId: parsedBody.modelId,
          startedAt,
          fallbackUsed: false,
          autoRouted: isAutoRequested,
          routingReason: initialRoutingReason,
          routingPolicy: isAutoRequested
            ? (parsedBody.routingPolicy ?? 'best_quality')
            : undefined,
          keySource: 'mock',
        });

        // Concurrent pre-stream bootstrap, BYOK key warm-up, slim thread context, RAG, and Tavily search
        const [, , threadSnapshot, thread, ragMatches, searchResult] =
          await Promise.all([
            ensureUserBootstrap(effectiveUserId),
            prewarmUserProviderKeys(effectiveUserId),
            getThreadContextSnapshot(resolvedThreadKey, effectiveUserId),
            ensureThreadExists({
              threadId: resolvedThreadKey,
              userId: effectiveUserId,
              workspaceId: parsedBody.workspaceId ?? null,
              activeModel: initialResolvedModel,
              title: lastUserMessage?.content.slice(0, 60) || 'New Conversation',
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

        if (upstreamAbort.signal.aborted) {
          return;
        }

        const userMsgId = crypto.randomUUID();
        if (lastUserMessage) {
          userSavePromise = saveThreadMessage({
            id: userMsgId,
            threadId: thread.id,
            userId: effectiveUserId,
            role: 'user',
            content: lastUserMessage.content,
            modelId: parsedBody.modelId,
            attachments,
            parentMessageId: parsedBody.parentMessageId ?? null,
            branchIndex: parsedBody.branchIndex ?? 0,
            status: 'complete',
          }).catch((err) => {
            console.error('Background user message save failed:', err);
          });
        }

        citations = searchResult?.citations ?? [];
        if (ragMatches.length > 0) {
          const ragCard: ToolCallRecord = {
            id: `rag-${Date.now()}`,
            kind: 'rag_lookup',
            title: 'Document RAG Hits',
            summary: `Matched ${ragMatches.length} chunk(s) across ${new Set(ragMatches.map((m) => m.file_name)).size} file(s)`,
            status: 'complete',
            details: ragMatches
              .slice(0, 4)
              .map((m) => `${m.file_name} (${(m.similarity * 100).toFixed(0)}%)`),
            createdAt: new Date().toISOString(),
          };
          toolCalls.push(ragCard);
          emit({ type: 'tool_call', toolCall: ragCard });
        }

        if (citations.length > 0) {
          const searchCard: ToolCallRecord = {
            id: `search-${Date.now()}`,
            kind: 'web_search',
            title: 'Tavily Web Search',
            summary: `Grounded with ${citations.length} live web source(s)`,
            status: 'complete',
            details: citations.slice(0, 4).map((c) => c.title || c.url),
            createdAt: new Date().toISOString(),
          };
          toolCalls.push(searchCard);
          emit({ type: 'tool_call', toolCall: searchCard });
          emit({ type: 'citations', citations });
        }

        const pinnedContextBlock =
          parsedBody.pinnedContexts.length > 0
            ? [
                '<pinned_context>',
                ...parsedBody.pinnedContexts.map(
                  (pin) => `### ${pin.title}\n${pin.content}`
                ),
                '</pinned_context>',
              ].join('\n\n')
            : '';
        const combinedBaseInstructions = [
          parsedBody.systemPrompt?.trim(),
          parsedBody.threadSystemPrompt?.trim() ||
            (typeof threadSnapshot?.system_prompt === 'string'
              ? threadSnapshot.system_prompt.trim()
              : ''),
        ]
          .filter(Boolean)
          .join('\n\n');

        const systemPromptSections = [
          formatHandoffSystemPrompt(
            parsedBody.handoffSummary ?? null,
            combinedBaseInstructions || undefined
          ),
          pinnedContextBlock,
          formatRagSystemContext(ragMatches),
          formatCitationsSystemContext(citations),
        ].filter(Boolean);

        const activeStream = await streamWithFallback({
          requestedModelId: parsedBody.modelId,
          routingPolicy: parsedBody.routingPolicy,
          orchestratorModelId: parsedBody.orchestratorModelId,
          userId: effectiveUserId,
          systemPrompt: systemPromptSections.join('\n\n'),
          messages: parsedBody.messages,
          attachments,
          tavilyEnabled: shouldWebSearch,
          temperature: parsedBody.modelParams?.temperature,
          maxOutputTokens: parsedBody.modelParams?.maxOutputTokens,
          topP: parsedBody.modelParams?.topP,
          abortSignal: upstreamAbort.signal,
          demoPreviewMode: parsedBody.demoPreviewMode,
        });

        resolvedModelId = activeStream.modelId;
        resolvedProvider = activeStream.provider;
        resolvedReason =
          activeStream.routingReason ?? activeStream.fallbackReason;

        emit({
          type: 'meta',
          threadId: thread.id,
          modelId: activeStream.modelId,
          resolvedModel: activeStream.modelId,
          requestedModelId: activeStream.requestedModelId,
          startedAt,
          fallbackUsed: activeStream.fallbackUsed,
          fallbackReason: activeStream.fallbackReason,
          autoRouted: activeStream.autoRouted,
          routingReason: activeStream.routingReason,
          routingPolicy: activeStream.routingPolicy,
          orchestratedBy: activeStream.orchestratedBy,
          keySource: activeStream.keySource,
        });

        for await (const delta of activeStream.textStream) {
          if (upstreamAbort.signal.aborted) {
            break;
          }
          accumulatedText += delta;
          emit({
            type: 'delta',
            text: delta,
          });

          const nowMs = Date.now();
          if (nowMs - lastPersistAt >= STREAM_PERSIST_INTERVAL_MS) {
            lastPersistAt = nowMs;
            const snapshotText = accumulatedText;
            persistInFlight = persistInFlight
              .then(() =>
                upsertStreamingMessage({
                  id: assistantMessageId,
                  threadId: thread.id,
                  userId: effectiveUserId,
                  content: snapshotText,
                  modelId: activeStream.modelId,
                  status: 'streaming',
                  citations,
                  toolCalls,
                  parentMessageId: parsedBody.parentMessageId ?? userMsgId,
                  branchIndex: parsedBody.branchIndex ?? 0,
                  routedFrom: activeStream.autoRouted
                    ? parsedBody.modelId
                    : null,
                  routingReason: activeStream.routingReason ?? null,
                })
              )
              .catch(() => {});
          }
        }

        const parsedThought = parseThinkingFromContent(accumulatedText);
        const latencyMs = Date.now() - startedAt;

        if (upstreamAbort.signal.aborted) {
          await Promise.all([userSavePromise, persistInFlight]);
          if (accumulatedText.trim().length > 0) {
            await upsertStreamingMessage({
              id: assistantMessageId,
              threadId: thread.id,
              userId: effectiveUserId,
              content: accumulatedText,
              modelId: resolvedModelId,
              status: 'stopped',
              citations,
              toolCalls,
              parentMessageId: parsedBody.parentMessageId ?? userMsgId,
              branchIndex: parsedBody.branchIndex ?? 0,
              reasoningText: parsedThought.thinking || null,
              routedFrom: activeStream.autoRouted ? parsedBody.modelId : null,
              routingReason: resolvedReason ?? null,
              latencyMs,
            }).catch((err) => {
              console.error('Stopped assistant message save failed:', err);
            });
          }
          return;
        }

        if (accumulatedText.trim().length === 0) {
          throw new Error(
            'No output generated by model stream. Check API key or try switching models.'
          );
        }

        const usage = await activeStream.getUsage();
        recordTokenUsage(
          effectiveUserId,
          usage.promptTokens + usage.completionTokens
        );

        emit({
          type: 'usage',
          usage,
        });

        await Promise.all([
          userSavePromise,
          persistInFlight,
          upsertStreamingMessage({
            id: assistantMessageId,
            threadId: thread.id,
            userId: effectiveUserId,
            content: accumulatedText,
            modelId: activeStream.modelId,
            status: 'complete',
            citations,
            toolCalls,
            tokenUsage: usage,
            parentMessageId: parsedBody.parentMessageId ?? userMsgId,
            branchIndex: parsedBody.branchIndex ?? 0,
            reasoningText: parsedThought.thinking || null,
            routedFrom: activeStream.autoRouted ? parsedBody.modelId : null,
            routingReason: activeStream.routingReason ?? null,
            latencyMs,
            costUsd: usage.estimatedCostUsd,
            errorInfo: activeStream.fallbackUsed
              ? {
                  code: 'MODEL_FALLBACK',
                  message:
                    activeStream.fallbackReason ?? 'Fallback activated',
                  fallbackUsed: true,
                }
              : null,
          }).catch((err) => {
            console.error('Assistant message persistence failed:', err);
          }),
        ]);

        emit({
          type: 'done',
          threadId: thread.id,
          modelId: activeStream.modelId,
          fallbackUsed: activeStream.fallbackUsed,
          status: 'complete',
        });

        recordModelCallTrace({
          userId: effectiveUserId,
          threadId: thread.id,
          policy:
            activeStream.routingPolicy ?? parsedBody.routingPolicy ?? 'direct',
          requestedModelId: parsedBody.modelId,
          selectedModelId: activeStream.modelId,
          provider: activeStream.provider,
          reason: resolvedReason,
          latencyMs,
          inputTokens: usage.promptTokens,
          outputTokens: usage.completionTokens,
          estimatedCostUsd: usage.estimatedCostUsd,
          status: 'ok',
        });
      } catch (err) {
        await Promise.all([userSavePromise, persistInFlight]);
        if (upstreamAbort.signal.aborted) {
          if (accumulatedText.trim().length > 0) {
            await upsertStreamingMessage({
              id: assistantMessageId,
              threadId: resolvedThreadKey,
              userId: effectiveUserId,
              content: accumulatedText,
              modelId: resolvedModelId,
              status: 'stopped',
              citations,
              toolCalls,
              latencyMs: Date.now() - startedAt,
            }).catch(() => {});
          }
        } else {
          const safeErrMessage = scrubSensitiveString(
            err instanceof Error
              ? err.message
              : 'Stream interrupted unexpectedly'
          );
          recordModelCallTrace({
            userId: effectiveUserId,
            threadId: resolvedThreadKey,
            policy: parsedBody.routingPolicy ?? 'direct',
            requestedModelId: parsedBody.modelId,
            selectedModelId: resolvedModelId,
            provider: resolvedProvider,
            latencyMs: Date.now() - startedAt,
            inputTokens: 0,
            outputTokens: 0,
            estimatedCostUsd: 0,
            status: 'error',
            errorMessage: safeErrMessage,
          });
          emit({
            type: 'error',
            code:
              err instanceof MissingApiKeyError
                ? err.code
                : 'STREAM_ERROR',
            message: safeErrMessage,
          });
        }
      } finally {
        req.signal.removeEventListener('abort', onClientAbort);
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
  });

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
