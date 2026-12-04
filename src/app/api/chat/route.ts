import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { formatHandoffSystemPrompt } from '@/lib/ai/handoff';
import { formatRagSystemContext, retrieveThreadRagContext } from '@/lib/ai/rag';
import { DEFAULT_MODEL_ID } from '@/lib/ai/registry';
import { streamWithFallback } from '@/lib/ai/router';
import {
  formatCitationsSystemContext,
  searchWebWithTavily,
} from '@/lib/ai/tavily';
import { isSupabaseMockMode } from '@/lib/db/env';
import { ensureThreadExists, saveThreadMessage } from '@/lib/db/queries';
import { checkRateLimit, recordTokenUsage } from '@/lib/security/rate-limit';
import { scrubSensitiveString } from '@/lib/security/sentry-scrub';
import { recordModelCallTrace } from '@/lib/telemetry/tracer';
import type { AttachmentRef, ChatSSEEvent, CitationRef } from '@/types/ai';

const CHAT_UUID_REGEX =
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
  const limit = checkRateLimit(effectiveUserId);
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

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let accumulatedText = '';
      let userSavePromise: Promise<unknown> = Promise.resolve();
      const startedAt = Date.now();
      let resolvedModelId = parsedBody.modelId;
      let resolvedProvider: string | undefined;
      let resolvedReason: string | undefined;

      try {
        // Immediate byte-0 ping transitions client UI into streaming state in <50ms
        controller.enqueue(encoder.encode(': ping\n\n'));

        const [thread, ragMatches, searchResult] = await Promise.all([
          ensureThreadExists({
            threadId: resolvedThreadKey,
            userId: effectiveUserId,
            workspaceId: parsedBody.workspaceId ?? null,
            activeModel: parsedBody.modelId,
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

        if (req.signal.aborted) {
          return;
        }

        // Persist user message asynchronously without delaying first token
        if (lastUserMessage) {
          userSavePromise = saveThreadMessage({
            threadId: thread.id,
            userId: effectiveUserId,
            role: 'user',
            content: lastUserMessage.content,
            modelId: parsedBody.modelId,
            attachments,
          }).catch((err) => {
            console.error('Background user message save failed:', err);
          });
        }

        const citations: CitationRef[] = searchResult?.citations ?? [];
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
          parsedBody.threadSystemPrompt?.trim(),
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
          temperature: parsedBody.modelParams?.temperature,
          maxOutputTokens: parsedBody.modelParams?.maxOutputTokens,
          topP: parsedBody.modelParams?.topP,
          abortSignal: req.signal,
        });

        resolvedModelId = activeStream.modelId;
        resolvedProvider = activeStream.provider;
        resolvedReason =
          activeStream.routingReason ?? activeStream.fallbackReason;

        controller.enqueue(
          encoder.encode(
            formatSseFrame({
              type: 'meta',
              threadId: thread.id,
              modelId: activeStream.modelId,
              requestedModelId: activeStream.requestedModelId,
              fallbackUsed: activeStream.fallbackUsed,
              fallbackReason: activeStream.fallbackReason,
              autoRouted: activeStream.autoRouted,
              routingReason: activeStream.routingReason,
              routingPolicy: activeStream.routingPolicy,
              orchestratedBy: activeStream.orchestratedBy,
              keySource: activeStream.keySource,
            })
          )
        );

        if (citations.length > 0) {
          controller.enqueue(
            encoder.encode(
              formatSseFrame({
                type: 'citations',
                citations,
              })
            )
          );
        }

        for await (const delta of activeStream.textStream) {
          if (req.signal.aborted) {
            break;
          }
          accumulatedText += delta;
          controller.enqueue(
            encoder.encode(
              formatSseFrame({
                type: 'delta',
                text: delta,
              })
            )
          );
        }

        if (!req.signal.aborted) {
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

          controller.enqueue(
            encoder.encode(
              formatSseFrame({
                type: 'usage',
                usage,
              })
            )
          );

          // Flush background user + assistant persistence before closing SSE stream
          await Promise.all([
            userSavePromise,
            saveThreadMessage({
              threadId: thread.id,
              userId: effectiveUserId,
              role: 'assistant',
              content: accumulatedText,
              modelId: activeStream.modelId,
              citations,
              tokenUsage: usage,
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

          controller.enqueue(
            encoder.encode(
              formatSseFrame({
                type: 'done',
                threadId: thread.id,
                modelId: activeStream.modelId,
                fallbackUsed: activeStream.fallbackUsed,
              })
            )
          );

          recordModelCallTrace({
            userId: effectiveUserId,
            threadId: thread.id,
            policy: activeStream.routingPolicy ?? parsedBody.routingPolicy ?? 'direct',
            requestedModelId: parsedBody.modelId,
            selectedModelId: activeStream.modelId,
            provider: activeStream.provider,
            reason: resolvedReason,
            latencyMs: Date.now() - startedAt,
            inputTokens: usage.promptTokens,
            outputTokens: usage.completionTokens,
            estimatedCostUsd: usage.estimatedCostUsd,
            status: 'ok',
          });
        }
      } catch (err) {
        await userSavePromise;
        if (!req.signal.aborted) {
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
          controller.enqueue(
            encoder.encode(
              formatSseFrame({
                type: 'error',
                code: 'STREAM_ERROR',
                message: safeErrMessage,
              })
            )
          );
        }
      } finally {
        controller.close();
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
