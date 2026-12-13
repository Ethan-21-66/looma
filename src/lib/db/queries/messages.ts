import type {
  AttachmentRef,
  CitationRef,
  TokenUsage,
  ToolCallRecord,
} from '@/types/ai';
import type {
  Database,
  Json,
  MessageRow,
  MessageStatus,
} from '@/types/database';
import { isSupabaseMockMode } from '../env';
import { createAdminSupabaseClient } from '../supabase-admin';
import { mockDb, UUID_REGEX } from './shared';

const { messages: mockMessages } = mockDb;

const MESSAGE_COLUMNS =
  'id, thread_id, user_id, role, content, model_id, compare_group_id, is_synthesized, attachments, citations, token_usage, error_info, parent_message_id, branch_index, feedback_rating, feedback_reason, reasoning_text, reasoning_ms, routed_from, routing_reason, tool_calls, latency_ms, cost_usd, status, created_at';

export async function saveThreadMessage(params: {
  id?: string;
  threadId: string;
  userId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  modelId?: string | null;
  compareGroupId?: string | null;
  isSynthesized?: boolean;
  attachments?: AttachmentRef[];
  citations?: CitationRef[];
  tokenUsage?: TokenUsage | null;
  errorInfo?: Json | null;
  parentMessageId?: string | null;
  branchIndex?: number;
  reasoningText?: string | null;
  reasoningMs?: number | null;
  routedFrom?: string | null;
  routingReason?: string | null;
  toolCalls?: ToolCallRecord[];
  latencyMs?: number | null;
  costUsd?: number | null;
  status?: MessageStatus;
  clientMessageId?: string | null;
}): Promise<MessageRow> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();
  const messageId = params.id ?? crypto.randomUUID();
  const status: MessageStatus = params.status ?? 'complete';
  const safeClientMsgId = params.clientMessageId?.trim() || null;

  const sanitizedAttachments = (params.attachments ?? []).map((att) => ({
    name: att.name,
    type: att.type,
    storagePath: att.storagePath,
    size: att.size,
  }));

  if (!admin || isSupabaseMockMode()) {
    const message: MessageRow = {
      id: messageId,
      thread_id: params.threadId,
      user_id: params.userId,
      role: params.role,
      content: params.content,
      model_id: params.modelId ?? null,
      compare_group_id: params.compareGroupId ?? null,
      is_synthesized: params.isSynthesized ?? false,
      attachments: sanitizedAttachments as unknown as Json,
      citations: (params.citations ?? []) as unknown as Json,
      token_usage: (params.tokenUsage as unknown as Json) ?? null,
      error_info: params.errorInfo ?? null,
      parent_message_id: params.parentMessageId ?? null,
      branch_index: params.branchIndex ?? 0,
      reasoning_text: params.reasoningText ?? null,
      reasoning_ms: params.reasoningMs ?? null,
      routed_from: params.routedFrom ?? null,
      routing_reason: params.routingReason ?? null,
      tool_calls: (params.toolCalls ?? []) as unknown as Json,
      latency_ms: params.latencyMs ?? null,
      cost_usd: params.costUsd ?? null,
      status,
      client_message_id: safeClientMsgId,
      created_at: now,
    };
    const existing = mockMessages.get(params.threadId) ?? [];
    const idx = existing.findIndex(
      (m) =>
        m.id === messageId ||
        (safeClientMsgId && m.user_id === params.userId && m.client_message_id === safeClientMsgId)
    );
    if (idx !== -1) {
      const next = [...existing];
      next[idx] = { ...existing[idx], ...message, id: existing[idx].id };
      mockMessages.set(params.threadId, next);
      return next[idx];
    } else {
      mockMessages.set(params.threadId, [...existing, message]);
    }
    return message;
  }

  if (!UUID_REGEX.test(params.threadId)) {
    throw new Error('Invalid threadId format.');
  }

  const safeParentId =
    params.parentMessageId && UUID_REGEX.test(params.parentMessageId)
      ? params.parentMessageId
      : null;

  const insertPayload: Database['public']['Tables']['messages']['Insert'] = {
    id: messageId,
    thread_id: params.threadId,
    user_id: params.userId,
    role: params.role,
    content: params.content,
    model_id: params.modelId ?? null,
    compare_group_id: params.compareGroupId ?? null,
    is_synthesized: params.isSynthesized ?? false,
    attachments: sanitizedAttachments as unknown as Json,
    citations: (params.citations ?? []) as unknown as Json,
    token_usage: (params.tokenUsage as unknown as Json) ?? null,
    error_info: params.errorInfo ?? null,
    parent_message_id: safeParentId,
    branch_index: params.branchIndex ?? 0,
    reasoning_text: params.reasoningText ?? null,
    reasoning_ms: params.reasoningMs ?? null,
    routed_from: params.routedFrom ?? null,
    routing_reason: params.routingReason ?? null,
    tool_calls: (params.toolCalls ?? []) as unknown as Json,
    latency_ms: params.latencyMs ?? null,
    cost_usd: params.costUsd ?? null,
    status,
    ...(safeClientMsgId ? { client_message_id: safeClientMsgId } : {}),
  };

  const { data, error } = await admin
    .from('messages')
    .upsert(insertPayload, { onConflict: 'id' })
    .select(MESSAGE_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(`Failed to save message: ${error?.message ?? 'unknown'}`);
  }

  return data;
}

export async function findMessageByClientMessageId(
  userId: string,
  clientMessageId: string
): Promise<MessageRow | null> {
  const safeKey = clientMessageId.trim();
  if (!safeKey) return null;
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    for (const rows of mockMessages.values()) {
      const hit = rows.find(
        (m) => m.user_id === userId && m.client_message_id === safeKey
      );
      if (hit) return hit;
    }
    return null;
  }

  try {
    const { data, error } = await admin
      .from('messages')
      .select(MESSAGE_COLUMNS)
      .eq('user_id', userId)
      .eq('client_message_id', safeKey)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return null;
    return data ?? null;
  } catch {
    return null;
  }
}

export async function upsertStreamingMessage(params: {
  id: string;
  threadId: string;
  userId: string;
  content: string;
  modelId: string | null;
  status: MessageStatus;
  citations?: CitationRef[];
  toolCalls?: ToolCallRecord[];
  tokenUsage?: TokenUsage | null;
  errorInfo?: Json | null;
  parentMessageId?: string | null;
  branchIndex?: number;
  reasoningText?: string | null;
  reasoningMs?: number | null;
  routedFrom?: string | null;
  routingReason?: string | null;
  latencyMs?: number | null;
  costUsd?: number | null;
}): Promise<MessageRow> {
  return saveThreadMessage({
    id: params.id,
    threadId: params.threadId,
    userId: params.userId,
    role: 'assistant',
    content: params.content,
    modelId: params.modelId,
    citations: params.citations,
    toolCalls: params.toolCalls,
    tokenUsage: params.tokenUsage,
    errorInfo: params.errorInfo,
    parentMessageId: params.parentMessageId,
    branchIndex: params.branchIndex,
    reasoningText: params.reasoningText,
    reasoningMs: params.reasoningMs,
    routedFrom: params.routedFrom,
    routingReason: params.routingReason,
    latencyMs: params.latencyMs,
    costUsd: params.costUsd,
    status: params.status,
  });
}

export async function listThreadMessages(
  threadId: string,
  userId: string
): Promise<MessageRow[]> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return (mockMessages.get(threadId) ?? [])
      .filter((m) => m.user_id === userId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }
  if (!UUID_REGEX.test(threadId)) return [];
  const { data, error } = await admin
    .from('messages')
    .select(MESSAGE_COLUMNS)
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(500);
  if (error || !data) return [];
  return data;
}

export async function updateMessageMetadata(params: {
  userId: string;
  messageId: string;
  feedbackRating?: -1 | 1 | null;
  feedbackReason?: string | null;
  branchIndex?: number;
}): Promise<boolean> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    for (const [tid, rows] of mockMessages.entries()) {
      const idx = rows.findIndex(
        (m) => m.id === params.messageId && m.user_id === params.userId
      );
      if (idx !== -1) {
        const next = [...rows];
        next[idx] = {
          ...next[idx],
          ...(params.feedbackRating !== undefined
            ? { feedback_rating: params.feedbackRating }
            : {}),
          ...(params.feedbackReason !== undefined
            ? { feedback_reason: params.feedbackReason }
            : {}),
          ...(params.branchIndex !== undefined
            ? { branch_index: params.branchIndex }
            : {}),
        };
        mockMessages.set(tid, next);
        return true;
      }
    }
    return false;
  }

  if (!UUID_REGEX.test(params.messageId)) return false;
  const patch: Database['public']['Tables']['messages']['Update'] = {};
  if (params.feedbackRating !== undefined) {
    patch.feedback_rating = params.feedbackRating;
  }
  if (params.feedbackReason !== undefined) {
    patch.feedback_reason = params.feedbackReason;
  }
  if (params.branchIndex !== undefined) {
    patch.branch_index = params.branchIndex;
  }
  const { error } = await admin
    .from('messages')
    .update(patch)
    .eq('id', params.messageId)
    .eq('user_id', params.userId);
  return !error;
}

export async function deleteThreadMessage(
  userId: string,
  messageId: string
): Promise<boolean> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    for (const [tid, rows] of mockMessages.entries()) {
      const filtered = rows.filter(
        (m) => !(m.id === messageId && m.user_id === userId)
      );
      if (filtered.length !== rows.length) {
        mockMessages.set(tid, filtered);
        return true;
      }
    }
    return false;
  }
  if (!UUID_REGEX.test(messageId)) return false;
  const { error } = await admin
    .from('messages')
    .delete()
    .eq('id', messageId)
    .eq('user_id', userId);
  return !error;
}
