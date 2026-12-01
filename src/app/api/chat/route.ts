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
import type { AttachmentRef, ChatSSEEvent, CitationRef } from '@/types/ai';

const AttachmentSchema = z.object({
  name: z.string(),
  type: z.string(),
  storagePath: z.string(),
  size: z.number(),
  kind: z.enum(['image', 'document']).optional(),
  dataUrl: z.string().optional(),
  chunkCount: z.number().optional(),
});

const ChatRequestSchema = z.object({
  threadId: z.string().min(1).optional(),
  workspaceId: z.string().optional(),
  modelId: z.string().min(1).default(DEFAULT_MODEL_ID),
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
});

function formatSseFrame(event: ChatSSEEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(req: Request) {
  const { userId } = await auth();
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

  let parsedBody;
  try {
    const json = await req.json();
    parsedBody = ChatRequestSchema.parse(json);
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid chat request payload',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  const lastUserMessage = [...parsedBody.messages]
    .reverse()
    .find((m) => m.role === 'user');
  const thread = await ensureThreadExists({
    threadId: parsedBody.threadId,
    userId: effectiveUserId,
    workspaceId: parsedBody.workspaceId ?? null,
    activeModel: parsedBody.modelId,
    title: lastUserMessage?.content.slice(0, 60) || 'New Conversation',
  });

  const attachments: AttachmentRef[] = parsedBody.attachments;

  if (lastUserMessage) {
    await saveThreadMessage({
      threadId: thread.id,
      userId: effectiveUserId,
      role: 'user',
      content: lastUserMessage.content,
      modelId: parsedBody.modelId,
      attachments,
    });
  }

  const userQuery = lastUserMessage?.content ?? '';
  const shouldWebSearch =
    parsedBody.tavilyEnabled || userQuery.trim().startsWith('/search');

  const [ragMatches, searchResult] = await Promise.all([
    userQuery
      ? retrieveThreadRagContext({
          threadId: thread.id,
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

  const citations: CitationRef[] = searchResult?.citations ?? [];
  const systemPromptSections = [
    formatHandoffSystemPrompt(
      parsedBody.handoffSummary ?? null,
      parsedBody.systemPrompt
    ),
    formatRagSystemContext(ragMatches),
    formatCitationsSystemContext(citations),
  ].filter(Boolean);

  let streamResult;
  try {
    streamResult = await streamWithFallback({
      requestedModelId: parsedBody.modelId,
      userId: effectiveUserId,
      systemPrompt: systemPromptSections.join('\n\n'),
      messages: parsedBody.messages,
      attachments,
      abortSignal: req.signal,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to initialize AI stream';
    return NextResponse.json(
      { error: message, code: 'PROVIDER_UNAVAILABLE' },
      { status: 502 }
    );
  }

  const encoder = new TextEncoder();
  const activeStream = streamResult;

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let accumulatedText = '';
      try {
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

          await saveThreadMessage({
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
                  message: activeStream.fallbackReason ?? 'Fallback activated',
                  fallbackUsed: true,
                }
              : null,
          });

          controller.enqueue(
            encoder.encode(
              formatSseFrame({
                type: 'usage',
                usage,
              })
            )
          );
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
        }
      } catch (err) {
        if (!req.signal.aborted) {
          controller.enqueue(
            encoder.encode(
              formatSseFrame({
                type: 'error',
                code: 'STREAM_ERROR',
                message:
                  err instanceof Error
                    ? err.message
                    : 'Stream interrupted unexpectedly',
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
