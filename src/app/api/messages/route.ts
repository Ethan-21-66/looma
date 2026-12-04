import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseMockMode } from '@/lib/db/env';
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

const PatchMessageSchema = z.object({
  messageId: z.string().min(1),
  feedbackRating: z.union([z.literal(-1), z.literal(1), z.null()]).optional(),
  feedbackReason: z.string().max(400).nullable().optional(),
  branchIndex: z.number().int().min(0).optional(),
});

export async function GET(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const threadId = new URL(req.url).searchParams.get('threadId');
  if (!threadId) {
    return NextResponse.json({ error: 'threadId is required' }, { status: 400 });
  }

  const rows = await listThreadMessages(threadId, effectiveUserId);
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

  return NextResponse.json({ messages });
}

export async function PATCH(req: Request) {
  const [{ userId }, rawJson] = await Promise.all([
    auth(),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  if (!rawJson.ok) {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = PatchMessageSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid message patch payload', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const ok = await updateMessageMetadata({
    userId: effectiveUserId,
    messageId: parsed.data.messageId,
    feedbackRating: parsed.data.feedbackRating,
    feedbackReason: parsed.data.feedbackReason,
    branchIndex: parsed.data.branchIndex,
  });

  return NextResponse.json({ ok });
}

export async function DELETE(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const id = new URL(req.url).searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Message id is required' }, { status: 400 });
  }
  const ok = await deleteThreadMessage(effectiveUserId, id);
  return NextResponse.json({ ok });
}
