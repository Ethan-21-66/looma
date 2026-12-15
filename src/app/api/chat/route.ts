import { parseRawErrorMessage } from '@/lib/ai/error-classify';
import { formatHandoffSystemPrompt } from '@/lib/ai/handoff';
import { generateThreadTitleWithOrchestrator } from '@/lib/ai/orchestrator';
import {
  formatRagSystemContext,
  retrieveThreadRagContextDetailed,
} from '@/lib/ai/rag';
import {
  AUTO_ROUTE_MODEL_ID,
  normalizeModelId,
  selectSmartRouteModel,
} from '@/lib/ai/registry';
import {
  prewarmUserProviderKeys,
  streamWithFallback,
} from '@/lib/ai/router';
import { truncateOnWordBoundary } from '@/lib/utils';
import {
  formatCitationsSystemContext,
  searchWebWithTavily,
} from '@/lib/ai/tavily';
import { parseThinkingFromContent } from '@/lib/ai/thinking';
import { requireApiContext } from '@/lib/api/auth-guard';
import { ChatRequestSchema, type ChatRequestPayload } from '@/lib/api/contracts';
import {
  jsonErrorResponse,
  normalizeProviderError,
} from '@/lib/api/errors';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  checkUserBudgetLimit,
  ensureThreadExists,
  ensureUserBootstrap,
  findMessageByClientMessageId,
  getThreadContextSnapshot,
  getUserProfilePreferences,
  saveThreadMessage,
  updateUserThread,
  upsertStreamingMessage,
} from '@/lib/db/queries';
import {
  acquireStreamSlot,
  acquireThreadTurnLock,
  recordTokenUsage,
  releaseStreamSlot,
  releaseThreadTurnLock,
} from '@/lib/security/rate-limit';
import { logger } from '@/lib/telemetry/logger';
import { recordModelCallTrace, scheduleAfter } from '@/lib/telemetry/tracer';
import type {
  AttachmentRef,
  ChatSSEEvent,
  CitationRef,
  ToolCallRecord,
} from '@/types/ai';

// Next.js 16 `cacheComponents: true` disallows `runtime`/`dynamic` exports while keeping `maxDuration`
export const maxDuration = 60;

const CHAT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STREAM_PERSIST_INTERVAL_MS = 1500;
const SSE_KEEPALIVE_INTERVAL_MS = 15_000;

function formatSseFrame(event: ChatSSEEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(req: Request) {
  const [ctx, rawJsonResult] = await Promise.all([
    requireApiContext(req, { bucket: 'chat' }),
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
          ? `Invalid chat request payload: ${rawJsonResult.err.message}`
          : 'Invalid JSON body',
      retryable: false,
      status: 400,
      requestId,
    });
  }

  const parsedResult = ChatRequestSchema.safeParse(rawJsonResult.data);
  if (!parsedResult.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid chat request payload',
      retryable: false,
      status: 400,
      requestId,
    });
  }
  const parsedBody: ChatRequestPayload = parsedResult.data;

  if (
    !isSupabaseMockMode() &&
    parsedBody.threadId &&
    !CHAT_UUID_REGEX.test(parsedBody.threadId)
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

  const resolvedThreadKey = parsedBody.threadId ?? crypto.randomUUID();
  const threadLockKey = `${effectiveUserId}:${resolvedThreadKey}`;
  const isPrivacyMode = Boolean(profilePrefs.privacyMode);

  if (parsedBody.clientMessageId && !isPrivacyMode) {
    const existingDuplicate = await findMessageByClientMessageId(
      effectiveUserId,
      parsedBody.clientMessageId
    );
    if (existingDuplicate) {
      return jsonErrorResponse({
        code: 'VALIDATION',
        message: 'Duplicate message submission ignored (already processed).',
        retryable: false,
        status: 409,
        requestId,
      });
    }
  }

  const threadLock = await acquireThreadTurnLock(threadLockKey);
  if (!threadLock.acquired) {
    return jsonErrorResponse({
      code: 'RATE_LIMITED',
      message: 'A response is already streaming for this thread. Wait or stop the active turn first.',
      retryable: true,
      status: 409,
      requestId,
    });
  }

  const streamSlot = await acquireStreamSlot(effectiveUserId);
  if (!streamSlot.allowed) {
    await releaseThreadTurnLock(threadLockKey, threadLock.lockToken);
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
  let lockReleased = false;
  const releaseLocks = async () => {
    if (lockReleased) return;
    lockReleased = true;
    await Promise.all([
      releaseThreadTurnLock(threadLockKey, threadLock.lockToken),
      releaseStreamSlot(effectiveUserId, streamLeaseId),
    ]);
  };

  const lastUserMessage = [...parsedBody.messages]
    .reverse()
    .find((m) => m.role === 'user');
  const attachments: AttachmentRef[] = parsedBody.attachments;
  const userQuery = lastUserMessage?.content ?? '';
  const shouldWebSearch =
    parsedBody.tavilyEnabled || userQuery.trim().startsWith('/search');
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

  let activeAbortFn: (() => void) | null = null;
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
      let resolvedOrchestratorSource: 'llm' | 'heuristic' | undefined;
      let citations: CitationRef[] = [];
      const toolCalls: ToolCallRecord[] = [];
      let lastPersistAt = startedAt;
      let firstDeltaAt: number | null = null;

      const upstreamAbort = new AbortController();
      const onClientAbort = () => {
        upstreamAbort.abort();
      };
      activeAbortFn = onClientAbort;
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

      let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
      try {
        keepAliveTimer = setInterval(() => {
          if (upstreamAbort.signal.aborted) return;
          try {
            controller.enqueue(encoder.encode(': ping\n\n'));
          } catch {
            // Stream closed
          }
        }, SSE_KEEPALIVE_INTERVAL_MS);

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
          keySource: 'resolving',
        });

        const initialWordBoundaryTitle = lastUserMessage?.content
          ? truncateOnWordBoundary(lastUserMessage.content, 56)
          : 'New Conversation';
        const fullDocumentFileNames = attachments
          .filter((a) => a.useFullDocument)
          .map((a) => a.name);

        // Concurrent pre-stream bootstrap, BYOK key warm-up, slim thread context, RAG, and Tavily search
        const [, , threadSnapshot, thread, ragResult, searchResult] =
          await Promise.all([
            ensureUserBootstrap(effectiveUserId),
            prewarmUserProviderKeys(effectiveUserId),
            getThreadContextSnapshot(resolvedThreadKey, effectiveUserId),
            isPrivacyMode
              ? Promise.resolve({
                  id: resolvedThreadKey,
                  title: lastUserMessage?.content
                    ? truncateOnWordBoundary(lastUserMessage.content, 56)
                    : 'Privacy Thread',
                })
              : ensureThreadExists({
                  threadId: resolvedThreadKey,
                  userId: effectiveUserId,
                  workspaceId: parsedBody.workspaceId ?? null,
                  activeModel: initialResolvedModel,
                  title: initialWordBoundaryTitle,
                }),
            userQuery
              ? retrieveThreadRagContextDetailed({
                  threadId: resolvedThreadKey,
                  userId: effectiveUserId,
                  query: userQuery,
                  fullDocumentFileNames,
                })
              : Promise.resolve({ matches: [], fileStats: [], fullDocumentMode: false }),
            shouldWebSearch && userQuery
              ? searchWebWithTavily({
                  query: userQuery.replace(/^\/search\s*/i, ''),
                  userId: effectiveUserId,
                  demoPreviewMode: parsedBody.demoPreviewMode,
                })
              : Promise.resolve(null),
          ]);
        const ragMatches = ragResult.matches;

        if (upstreamAbort.signal.aborted) {
          return;
        }

        const userMsgId = crypto.randomUUID();
        if (lastUserMessage && !isPrivacyMode) {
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
            clientMessageId: parsedBody.clientMessageId ?? null,
          }).catch((err) => {
            console.error('Background user message save failed:', err);
          });
        }

        citations = searchResult?.citations ?? [];
        if (ragMatches.length > 0) {
          const perFileDetails = ragResult.fileStats.map(
            (stat) =>
              `${stat.fileName}: used ${stat.usedChunks} of ${stat.totalChunks} chunk(s)${stat.fullDocument ? ' (full doc)' : ''}`
          );
          const totalAvailable = ragResult.fileStats.reduce(
            (sum, s) => sum + s.totalChunks,
            0
          );
          const ragCard: ToolCallRecord = {
            id: `rag-${Date.now()}`,
            kind: 'rag_lookup',
            title: 'Document RAG Hits',
            summary:
              ragResult.fileStats.length > 0
                ? `Used ${ragMatches.length} of ${totalAvailable} chunk(s) across ${ragResult.fileStats.length} file(s)${ragResult.fullDocumentMode ? ' · Full-doc mode' : ''}`
                : `Matched ${ragMatches.length} chunk(s) across ${new Set(ragMatches.map((m) => m.file_name)).size} file(s)`,
            status: 'complete',
            details:
              perFileDetails.length > 0
                ? perFileDetails
                : ragMatches
                    .slice(0, 6)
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
            title:
              searchResult?.source === 'demo_preview'
                ? 'Tavily Web Search (Demo Preview)'
                : 'Tavily Web Search',
            summary: `Grounded with ${citations.length} ${searchResult?.source === 'demo_preview' ? 'demo preview' : 'live web'} source(s)`,
            status: 'complete',
            details: citations.slice(0, 4).map((c) => c.title || c.url),
            createdAt: new Date().toISOString(),
          };
          toolCalls.push(searchCard);
          emit({ type: 'tool_call', toolCall: searchCard });
          emit({ type: 'citations', citations });
        } else if (shouldWebSearch && searchResult && !searchResult.ok) {
          const errorSearchCard: ToolCallRecord = {
            id: `search-err-${Date.now()}`,
            kind: 'web_search',
            title: 'Tavily Web Search',
            summary:
              searchResult.errorMessage ??
              'Web search unavailable; continuing without unverified web citations.',
            status: 'error',
            createdAt: new Date().toISOString(),
          };
          toolCalls.push(errorSearchCard);
          emit({ type: 'tool_call', toolCall: errorSearchCard });
        }

        const effectivePinnedContexts =
          parsedBody.pinnedContexts.length > 0
            ? parsedBody.pinnedContexts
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
          parsedBody.systemPrompt?.trim(),
          parsedBody.threadSystemPrompt?.trim() ||
            (typeof threadSnapshot?.system_prompt === 'string'
              ? threadSnapshot.system_prompt.trim()
              : ''),
        ]
          .filter(Boolean)
          .join('\n\n');

        const currentDate = new Date().toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
        const hasFileExportIntent =
          /\b(pdf|docx|word\s+doc(?:ument)?|export|downloadable|printable|save\s+as\s+pdf|make\s+a\s+pdf|create\s+a\s+pdf)\b/i.test(
            userQuery
          );
        const runtimeGroundingRules = [
          `<runtime_context>Today's date is ${currentDate}. Always use this current date unless the user explicitly specifies a different date.</runtime_context>`,
          'GROUNDING & CITATION INTEGRITY: Never invent or fabricate bibliographic references, DOIs, URLs, roll numbers, instructor names, or statistics. Only cite references explicitly present in the uploaded documents or live web search results. Whenever a template requires references or personal metadata not present in the sources, use visible placeholders such as [Author, Year — Insert verified source] or [Insert Detail].',
          'FORMATTING: When writing structured templates or HTML blocks inside Markdown, use <strong> and <em> inside HTML tags rather than Markdown **bold** inside raw <p> tags.',
          hasFileExportIntent
            ? 'FILE & CANVAS DELIVERABLE RULE: Chat itself cannot attach binary PDF or DOCX files directly. Output the complete, publication-ready document inside a single ```markdown fenced code block so Looma automatically opens it in Living Canvas, and conclude with one brief line telling the user they can click Export → Print / Save PDF or Export → Word (.docx) in Living Canvas.'
            : '',
        ]
          .filter(Boolean)
          .join('\n');

        const systemPromptSections = [
          formatHandoffSystemPrompt(
            parsedBody.handoffSummary ?? null,
            combinedBaseInstructions || undefined
          ),
          runtimeGroundingRules,
          pinnedContextBlock,
          formatRagSystemContext(ragMatches),
          formatCitationsSystemContext(citations),
        ].filter(Boolean);

        // Generate a clean AI thread title in parallel with the first reply so truncated fallbacks never linger
        const shouldGenerateTitleEarly =
          !isPrivacyMode &&
          parsedBody.messages.filter((m) => m.role === 'user').length === 1 &&
          userQuery.trim().length > 0 &&
          (thread.title === 'New Conversation' ||
            thread.title === initialWordBoundaryTitle);
        let earlyTitleEmitted = false;
        if (shouldGenerateTitleEarly) {
          void generateThreadTitleWithOrchestrator({
            userMessage: userQuery,
            orchestratorModelId: parsedBody.orchestratorModelId,
            fallbackModelId: initialResolvedModel,
            userId: effectiveUserId,
          })
            .then(async (generated) => {
              const nextTitle = generated.text?.trim();
              if (!nextTitle) return;
              earlyTitleEmitted = true;
              emit({ type: 'title', threadId: thread.id, title: nextTitle });
              await updateUserThread({
                userId: effectiveUserId,
                threadId: thread.id,
                title: nextTitle,
              });
            })
            .catch(() => {});
        }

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
          activeStream.routingReason && activeStream.fallbackReason
            ? `${activeStream.routingReason} | ${activeStream.fallbackReason}`
            : (activeStream.fallbackReason ?? activeStream.routingReason);
        resolvedOrchestratorSource = activeStream.orchestratorSource;

        emit({
          type: 'meta',
          threadId: thread.id,
          modelId: activeStream.modelId,
          resolvedModel: activeStream.modelId,
          requestedModelId: activeStream.requestedModelId,
          startedAt,
          fallbackUsed: activeStream.fallbackUsed,
          fallbackReason: activeStream.fallbackReason,
          failedModelId: activeStream.failedModelId,
          failureCode: activeStream.failureCode,
          rawFallbackError: activeStream.rawFallbackError,
          restarted: activeStream.restarted,
          capabilityWarning: activeStream.capabilityWarning,
          routing: activeStream.routing,
          autoRouted: activeStream.autoRouted,
          routingReason: activeStream.routingReason,
          routingPolicy: activeStream.routingPolicy,
          orchestratedBy: activeStream.orchestratedBy,
          orchestratorSource: activeStream.orchestratorSource,
          keySource: activeStream.keySource,
        });

        for await (const delta of activeStream.textStream) {
          if (upstreamAbort.signal.aborted) {
            break;
          }
          if (firstDeltaAt === null && delta.length > 0) {
            firstDeltaAt = Date.now();
          }
          accumulatedText += delta;
          emit({
            type: 'delta',
            text: delta,
          });

          const nowMs = Date.now();
          if (!isPrivacyMode && nowMs - lastPersistAt >= STREAM_PERSIST_INTERVAL_MS) {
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
          if (!isPrivacyMode && accumulatedText.trim().length > 0) {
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
          isPrivacyMode
            ? Promise.resolve()
            : upsertStreamingMessage({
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

        if (
          !earlyTitleEmitted &&
          !isPrivacyMode &&
          userQuery.trim().length > 0 &&
          accumulatedText.trim().length > 0 &&
          (thread.title === 'New Conversation' ||
            thread.title === initialWordBoundaryTitle)
        ) {
          scheduleAfter(async () => {
            try {
              const generated = await generateThreadTitleWithOrchestrator({
                userMessage: userQuery,
                assistantMessage: accumulatedText.slice(0, 600),
                orchestratorModelId: parsedBody.orchestratorModelId,
                fallbackModelId: activeStream.modelId,
                userId: effectiveUserId,
              });
              if (generated.text) {
                await updateUserThread({
                  userId: effectiveUserId,
                  threadId: thread.id,
                  title: generated.text,
                });
              }
            } catch {
              // Background title update failure must never fail stream completion
            }
          });
        }

        recordModelCallTrace({
          userId: effectiveUserId,
          threadId: thread.id,
          policy:
            activeStream.routingPolicy ?? parsedBody.routingPolicy ?? 'direct',
          requestedModelId: parsedBody.modelId,
          selectedModelId: activeStream.modelId,
          provider: activeStream.provider,
          reason: resolvedReason,
          ttftMs: firstDeltaAt ? firstDeltaAt - startedAt : latencyMs,
          latencyMs,
          inputTokens: usage.promptTokens,
          outputTokens: usage.completionTokens,
          cachedTokens: usage.cachedTokens,
          reasoningTokens: usage.reasoningTokens,
          estimatedCostUsd: usage.estimatedCostUsd,
          fallbackUsed: activeStream.fallbackUsed,
          requestId,
          privacyMode: profilePrefs.privacyMode,
          orchestratorSource: activeStream.orchestratorSource,
          status: 'ok',
        });
      } catch (err) {
        await Promise.all([userSavePromise, persistInFlight]);
        if (upstreamAbort.signal.aborted) {
          if (!isPrivacyMode && accumulatedText.trim().length > 0) {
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
          const normalizedErr = normalizeProviderError(err, {
            provider: resolvedProvider,
            requestId,
            fallbackCode: 'UPSTREAM_5XX',
          });
          logger.warn('chat.stream_error', {
            requestId,
            userId: effectiveUserId,
            provider: resolvedProvider,
            model: resolvedModelId,
            privacyMode: profilePrefs.privacyMode,
            code: normalizedErr.code,
          });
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
            requestId,
            privacyMode: profilePrefs.privacyMode,
            orchestratorSource: resolvedOrchestratorSource,
            status: 'error',
            errorMessage: normalizedErr.message,
          });
          const parsedErr = parseRawErrorMessage(normalizedErr.message);
          emit({
            type: 'error',
            code: normalizedErr.code,
            message: parsedErr.plainSummary,
            rawDetails: parsedErr.rawDetails || normalizedErr.message,
          });
        }
      } finally {
        if (keepAliveTimer) {
          clearInterval(keepAliveTimer);
        }
        req.signal.removeEventListener('abort', onClientAbort);
        await releaseLocks();
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
    async cancel() {
      activeAbortFn?.();
      await releaseLocks();
    },
  });

  return new Response(body, {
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
