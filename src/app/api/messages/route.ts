import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import { PatchMessageSchema } from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import {
  deleteThreadMessage,
  listThreadMessages,
  updateMessageMetadata,
} from '@/lib/db/queries';
import type {
  AttachmentRef,
  CitationRef,
  TokenUsage,
  ToolCallRecord,
  UnifiedMessage,
} from '@/types/ai';

export async function GET(req: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }
  const threadId = new URL(req.url).searchParams.get('threadId');
  if (!threadId) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'threadId is required',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const rows = await listThreadMessages(threadId, ctx.userId);
  const messages: UnifiedMessage[] = rows.map((row) => ({
    id: row.id,
    threadId: row.thread_id,
    role: row.role,
    content: row.content,
    modelId: row.model_id,
    status: row.status ?? 'complete',
    compareGroupId: row.compare_group_id,
    compareLatencyMs: row.latency_ms ?? undefined,
    isSynthesized: row.is_synthesized,
    attachments: Array.isArray(row.attachments)
      ? (row.attachments as unknown as AttachmentRef[])
      : [],
    citations: Array.isArray(row.citations)
      ? (row.citations as unknown as CitationRef[])
      : [],
    toolCalls: Array.isArray(row.tool_calls)
      ? (row.tool_calls as unknown as ToolCallRecord[])
      : [],
    tokenUsage: (row.token_usage as unknown as TokenUsage) ?? null,
    thinking: row.reasoning_text ?? undefined,
    thinkingDurationMs: row.reasoning_ms ?? undefined,
    autoRouted: Boolean(row.routed_from),
    routingReason: row.routing_reason ?? undefined,
    parentMessageId: row.parent_message_id ?? null,
    branchIndex: row.branch_index ?? 0,
    feedback:
      row.feedback_rating === 1 || row.feedback_rating === -1
        ? {
            rating: row.feedback_rating === 1 ? 'up' : 'down',
            reason: row.feedback_reason ?? undefined,
            updatedAt: row.created_at,
          }
        : null,
    createdAt: row.created_at,
  }));

  return withRequestIdHeader(NextResponse.json({ messages }), ctx.requestId);
}

export async function PATCH(req: Request) {
  const [ctx, rawJson] = await Promise.all([
    requireApiContext(req, { bucket: 'default' }),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);
  if (!ctx.ok) {
    return ctx.response;
  }
  if (!rawJson.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid JSON payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsed = PatchMessageSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid message patch payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const ok = await updateMessageMetadata({
    userId: ctx.userId,
    messageId: parsed.data.messageId,
    feedbackRating: parsed.data.feedbackRating,
    feedbackReason: parsed.data.feedbackReason,
    branchIndex: parsed.data.branchIndex,
  });

  return withRequestIdHeader(NextResponse.json({ ok }), ctx.requestId);
}

export async function DELETE(req: Request) {
  const ctx = await requireApiContext(req, { bucket: 'default' });
  if (!ctx.ok) {
    return ctx.response;
  }
  const id = new URL(req.url).searchParams.get('id');
  if (!id) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Message id is required',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const ok = await deleteThreadMessage(ctx.userId, id);
  return withRequestIdHeader(NextResponse.json({ ok }), ctx.requestId);
}
