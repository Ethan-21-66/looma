import type {
  AttachmentRef,
  HandoffLedger,
  PinnedContextItem,
  WorkspaceItem,
} from '@/types/ai';
import type {
  Database,
  Json,
  ThreadMode,
  ThreadRow,
  WorkspaceRow,
} from '@/types/database';
import { DEFAULT_COMPARE_MODELS, normalizeModelId } from '@/lib/ai/registry';
import { invalidateUserBootstrapCache } from '@/lib/server/runtime-cache';
import { isSupabaseMockMode } from '../env';
import { createAdminSupabaseClient } from '../supabase-admin';
import { listThreadMessages } from './messages';
import { ensureUserBootstrap } from './profile';
import {
  mockDb,
  type ThreadSummary,
  toWorkspaceItem,
  UUID_REGEX,
  WORKSPACE_COLUMNS,
} from './shared';

const {
  workspaces: mockWorkspaces,
  threads: mockThreads,
  messages: mockMessages,
} = mockDb;

const THREAD_SIDEBAR_COLUMNS =
  'id, workspace_id, title, mode, active_model, is_pinned, updated_at';
const THREAD_CONTEXT_COLUMNS =
  'id, workspace_id, active_model, mode, handoff_summary, system_prompt, pinned_context';
const THREAD_FULL_COLUMNS =
  'id, workspace_id, user_id, title, mode, active_model, compare_models, handoff_summary, is_pinned, created_at, updated_at';

export async function ensureThreadExists(params: {
  threadId?: string;
  userId: string;
  workspaceId?: string | null;
  activeModel: string;
  mode?: ThreadMode;
  title?: string;
}): Promise<ThreadRow> {
  const now = new Date().toISOString();
  const threadId = params.threadId ?? crypto.randomUUID();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    await ensureUserBootstrap(params.userId);
    const existing = mockThreads.get(threadId);
    if (existing) {
      if (existing.user_id !== params.userId) {
        throw new Error('Forbidden: thread belongs to another user.');
      }
      return {
        ...existing,
        active_model: normalizeModelId(existing.active_model),
      };
    }

    const created: ThreadRow = {
      id: threadId,
      workspace_id: params.workspaceId ?? null,
      user_id: params.userId,
      title: params.title ?? 'New Conversation',
      mode: params.mode ?? 'chat',
      active_model: normalizeModelId(params.activeModel),
      compare_models: [...DEFAULT_COMPARE_MODELS],
      handoff_summary: null,
      is_pinned: false,
      created_at: now,
      updated_at: now,
    };
    mockThreads.set(threadId, created);
    return created;
  }

  if (!UUID_REGEX.test(threadId)) {
    throw new Error('Invalid threadId format.');
  }

  let verifiedWorkspaceId: string | null = null;
  const workspaceCheckPromise =
    params.workspaceId && UUID_REGEX.test(params.workspaceId)
      ? admin
          .from('workspaces')
          .select('id')
          .eq('id', params.workspaceId)
          .eq('user_id', params.userId)
          .maybeSingle()
      : Promise.resolve({ data: null });

  const [, { data: existing }, { data: ownedWs }] = await Promise.all([
    ensureUserBootstrap(params.userId),
    admin
      .from('threads')
      .select(THREAD_FULL_COLUMNS)
      .eq('id', threadId)
      .eq('user_id', params.userId)
      .maybeSingle(),
    workspaceCheckPromise,
  ]);
  verifiedWorkspaceId = ownedWs?.id ?? null;

  if (existing) {
    return {
      ...existing,
      active_model: normalizeModelId(existing.active_model),
      compare_models: (existing.compare_models ?? []).map(normalizeModelId),
    };
  }

  const { data: inserted, error } = await admin
    .from('threads')
    .insert({
      id: threadId,
      user_id: params.userId,
      workspace_id: verifiedWorkspaceId,
      title: params.title ?? 'New Conversation',
      mode: params.mode ?? 'chat',
      active_model: normalizeModelId(params.activeModel),
      compare_models: [...DEFAULT_COMPARE_MODELS],
    })
    .select(THREAD_FULL_COLUMNS)
    .single();

  if (error || !inserted) {
    throw new Error(`Failed to create thread: ${error?.message ?? 'unknown'}`);
  }

  return inserted;
}

export async function getThreadContextSnapshot(
  threadId: string,
  userId: string
): Promise<{
  id: string;
  workspace_id?: string | null;
  active_model: string;
  mode: ThreadMode;
  handoff_summary: Json | null;
  system_prompt?: string | null;
  pinned_context?: Json | null;
} | null> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const existing = mockThreads.get(threadId);
    if (!existing || existing.user_id !== userId) return null;
    return {
      id: existing.id,
      active_model: normalizeModelId(existing.active_model),
      mode: existing.mode,
      handoff_summary: existing.handoff_summary ?? null,
      system_prompt: existing.system_prompt ?? null,
      pinned_context: existing.pinned_context ?? null,
    };
  }
  if (!UUID_REGEX.test(threadId)) return null;
  try {
    const { data } = await admin
      .from('threads')
      .select(THREAD_CONTEXT_COLUMNS)
      .eq('id', threadId)
      .eq('user_id', userId)
      .maybeSingle();
    return data ?? null;
  } catch {
    return null;
  }
}

export async function updateThreadModelAndHandoff(params: {
  threadId: string;
  userId: string;
  activeModel: string;
  handoffSummary: HandoffLedger;
}): Promise<void> {
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const existing = mockThreads.get(params.threadId);
    if (existing && existing.user_id === params.userId) {
      mockThreads.set(params.threadId, {
        ...existing,
        active_model: params.activeModel,
        handoff_summary: params.handoffSummary as unknown as Json,
        updated_at: new Date().toISOString(),
      });
    }
    return;
  }

  if (!UUID_REGEX.test(params.threadId)) {
    throw new Error('Invalid threadId format.');
  }

  const { error } = await admin
    .from('threads')
    .update({
      active_model: params.activeModel,
      handoff_summary: params.handoffSummary as unknown as Json,
    })
    .eq('id', params.threadId)
    .eq('user_id', params.userId);

  if (error) {
    throw new Error(`Failed to update thread handoff: ${error.message}`);
  }
}

export async function listUserWorkspaces(
  userId: string,
  email?: string | null
): Promise<WorkspaceItem[]> {
  return ensureUserBootstrap(userId, email);
}

export async function createUserWorkspace(params: {
  userId: string;
  name: string;
  icon?: string;
  color?: string;
  systemPrompt?: string | null;
}): Promise<WorkspaceItem> {
  await ensureUserBootstrap(params.userId);
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const existing = mockWorkspaces.get(params.userId) ?? [];
    const created: WorkspaceRow = {
      id: `ws-${crypto.randomUUID().slice(0, 8)}`,
      user_id: params.userId,
      name: params.name.trim(),
      icon: params.icon ?? 'folder',
      color: params.color ?? '#E04422',
      system_prompt: params.systemPrompt ?? null,
      sort_order: existing.length,
      created_at: now,
      updated_at: now,
    };
    mockWorkspaces.set(params.userId, [...existing, created]);
    invalidateUserBootstrapCache(params.userId);
    return toWorkspaceItem(created);
  }

  const { data: existing } = await admin
    .from('workspaces')
    .select('id')
    .eq('user_id', params.userId);

  const { data, error } = await admin
    .from('workspaces')
    .insert({
      user_id: params.userId,
      name: params.name.trim(),
      icon: params.icon ?? 'folder',
      color: params.color ?? '#E04422',
      system_prompt: params.systemPrompt ?? null,
      sort_order: existing?.length ?? 0,
    })
    .select(WORKSPACE_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(`Failed to create workspace: ${error?.message ?? 'unknown'}`);
  }

  invalidateUserBootstrapCache(params.userId);
  return toWorkspaceItem(data);
}

export async function updateUserWorkspace(params: {
  userId: string;
  workspaceId: string;
  name?: string;
  icon?: string;
  color?: string;
  systemPrompt?: string | null;
}): Promise<WorkspaceItem | null> {
  const admin = createAdminSupabaseClient();
  const now = new Date().toISOString();

  if (!admin || isSupabaseMockMode()) {
    const existing = mockWorkspaces.get(params.userId) ?? [];
    let updatedItem: WorkspaceRow | null = null;
    const next = existing.map((ws) => {
      if (ws.id !== params.workspaceId) return ws;
      updatedItem = {
        ...ws,
        name: params.name !== undefined ? params.name.trim() : ws.name,
        icon: params.icon ?? ws.icon,
        color: params.color ?? ws.color,
        system_prompt:
          params.systemPrompt !== undefined
            ? params.systemPrompt
            : ws.system_prompt,
        updated_at: now,
      };
      return updatedItem;
    });
    mockWorkspaces.set(params.userId, next);
    invalidateUserBootstrapCache(params.userId);
    return updatedItem ? toWorkspaceItem(updatedItem) : null;
  }

  const patch: Database['public']['Tables']['workspaces']['Update'] = {};
  if (params.name !== undefined) patch.name = params.name.trim();
  if (params.icon !== undefined) patch.icon = params.icon;
  if (params.color !== undefined) patch.color = params.color;
  if (params.systemPrompt !== undefined) {
    patch.system_prompt = params.systemPrompt;
  }

  const { data, error } = await admin
    .from('workspaces')
    .update(patch)
    .eq('id', params.workspaceId)
    .eq('user_id', params.userId)
    .select(WORKSPACE_COLUMNS)
    .maybeSingle();

  invalidateUserBootstrapCache(params.userId);
  if (error) {
    throw new Error(`Failed to update workspace: ${error.message}`);
  }
  return data ? toWorkspaceItem(data) : null;
}

export async function deleteUserWorkspace(
  userId: string,
  workspaceId: string
): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const existing = mockWorkspaces.get(userId) ?? [];
    mockWorkspaces.set(
      userId,
      existing.filter((ws) => ws.id !== workspaceId)
    );
    invalidateUserBootstrapCache(userId);
    return;
  }

  const { error } = await admin
    .from('workspaces')
    .delete()
    .eq('id', workspaceId)
    .eq('user_id', userId);

  invalidateUserBootstrapCache(userId);
  if (error) {
    throw new Error(`Failed to delete workspace: ${error.message}`);
  }
}

export async function listUserThreads(
  userId: string,
  options?: { limit?: number; offset?: number; cursor?: string; search?: string }
): Promise<ThreadSummary[]> {
  const limit = Math.min(100, Math.max(1, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
  const cursor = options?.cursor?.trim();
  const q = options?.search?.trim().toLowerCase() ?? '';

  const normalizeSummary = (row: ThreadSummary): ThreadSummary => ({
    id: row.id,
    workspace_id: row.workspace_id,
    title: row.title,
    mode: row.mode,
    active_model: normalizeModelId(row.active_model),
    is_pinned: row.is_pinned,
    updated_at: row.updated_at,
  });

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return Array.from(mockThreads.values())
      .filter(
        (t) =>
          t.user_id === userId &&
          !t.deleted_at &&
          (!cursor || t.updated_at < cursor) &&
          (!q || t.title.toLowerCase().includes(q))
      )
      .map(normalizeSummary)
      .sort((a, b) => {
        if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
        return b.updated_at.localeCompare(a.updated_at);
      })
      .slice(offset, offset + limit);
  }

  let query = admin
    .from('threads')
    .select(THREAD_SIDEBAR_COLUMNS)
    .eq('user_id', userId)
    .is('deleted_at', null)
    .order('is_pinned', { ascending: false })
    .order('updated_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (cursor) {
    query = query.lt('updated_at', cursor);
  }
  if (q) {
    query = query.ilike('title', `%${q}%`);
  }

  const { data, error } = await query;

  if (error || !data) return [];
  return data.map(normalizeSummary);
}

export async function updateUserThread(params: {
  userId: string;
  threadId: string;
  title?: string;
  isPinned?: boolean;
  workspaceId?: string | null;
  activeModel?: string;
  mode?: ThreadMode;
  systemPrompt?: string | null;
  pinnedContext?: PinnedContextItem[];
}): Promise<ThreadRow | null> {
  const admin = createAdminSupabaseClient();
  const now = new Date().toISOString();

  if (!admin || isSupabaseMockMode()) {
    const existing = mockThreads.get(params.threadId);
    if (!existing || existing.user_id !== params.userId) return null;
    const updated: ThreadRow = {
      ...existing,
      title: params.title !== undefined ? params.title.trim() : existing.title,
      is_pinned:
        params.isPinned !== undefined ? params.isPinned : existing.is_pinned,
      workspace_id:
        params.workspaceId !== undefined
          ? params.workspaceId
          : existing.workspace_id,
      active_model: params.activeModel ?? existing.active_model,
      mode: params.mode ?? existing.mode,
      system_prompt:
        params.systemPrompt !== undefined
          ? params.systemPrompt?.trim() || null
          : existing.system_prompt,
      pinned_context:
        params.pinnedContext !== undefined
          ? (params.pinnedContext as unknown as Json)
          : existing.pinned_context,
      updated_at: now,
    };
    mockThreads.set(params.threadId, updated);
    return updated;
  }

  if (!UUID_REGEX.test(params.threadId)) {
    return null;
  }

  const patch: Database['public']['Tables']['threads']['Update'] = {};
  if (params.title !== undefined) patch.title = params.title.trim();
  if (params.isPinned !== undefined) patch.is_pinned = params.isPinned;
  if (params.workspaceId !== undefined) {
    if (params.workspaceId && UUID_REGEX.test(params.workspaceId)) {
      const { data: ownedWs } = await admin
        .from('workspaces')
        .select('id')
        .eq('id', params.workspaceId)
        .eq('user_id', params.userId)
        .maybeSingle();
      patch.workspace_id = ownedWs?.id ?? null;
    } else {
      patch.workspace_id = null;
    }
  }
  if (params.activeModel !== undefined) patch.active_model = params.activeModel;
  if (params.mode !== undefined) patch.mode = params.mode;
  if (params.systemPrompt !== undefined) {
    patch.system_prompt = params.systemPrompt?.trim() || null;
  }
  if (params.pinnedContext !== undefined) {
    patch.pinned_context = params.pinnedContext as unknown as Json;
  }

  const { data, error } = await admin
    .from('threads')
    .update(patch)
    .eq('id', params.threadId)
    .eq('user_id', params.userId)
    .select(THREAD_FULL_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to update thread: ${error.message}`);
  }
  return data ?? null;
}

export async function duplicateUserThread(params: {
  userId: string;
  sourceThreadId: string;
  newThreadId?: string;
}): Promise<ThreadRow | null> {
  const admin = createAdminSupabaseClient();
  const now = new Date().toISOString();
  const targetId = params.newThreadId?.trim() || crypto.randomUUID();

  if (!admin || isSupabaseMockMode()) {
    const src = mockThreads.get(params.sourceThreadId);
    if (!src || src.user_id !== params.userId) return null;
    const cloned: ThreadRow = {
      ...src,
      id: targetId,
      title: `${src.title} (Copy)`.slice(0, 80),
      is_pinned: false,
      share_token: null,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    };
    mockThreads.set(targetId, cloned);
    const srcMsgs = (mockMessages.get(params.sourceThreadId) ?? []).map((m) => ({
      ...m,
      id: crypto.randomUUID(),
      thread_id: targetId,
      client_message_id: null,
    }));
    mockMessages.set(targetId, srcMsgs);
    return cloned;
  }

  if (!UUID_REGEX.test(params.sourceThreadId) || !UUID_REGEX.test(targetId)) {
    return null;
  }

  const { data: src, error: srcErr } = await admin
    .from('threads')
    .select(THREAD_FULL_COLUMNS)
    .eq('id', params.sourceThreadId)
    .eq('user_id', params.userId)
    .maybeSingle();
  if (srcErr || !src) return null;

  const { data: created, error: createErr } = await admin
    .from('threads')
    .insert({
      id: targetId,
      user_id: params.userId,
      workspace_id: src.workspace_id,
      title: `${src.title} (Copy)`.slice(0, 80),
      mode: src.mode,
      active_model: src.active_model,
      compare_models: src.compare_models,
      handoff_summary: src.handoff_summary,
      is_pinned: false,
    })
    .select(THREAD_FULL_COLUMNS)
    .single();
  if (createErr || !created) {
    throw new Error(`Failed to duplicate thread: ${createErr?.message ?? 'unknown'}`);
  }

  const srcMsgs = await listThreadMessages(params.sourceThreadId, params.userId);
  if (srcMsgs.length > 0) {
    await admin.from('messages').insert(
      srcMsgs.map((m) => ({
        id: crypto.randomUUID(),
        thread_id: targetId,
        user_id: params.userId,
        role: m.role,
        content: m.content,
        model_id: m.model_id,
        compare_group_id: m.compare_group_id,
        is_synthesized: m.is_synthesized,
        attachments: m.attachments,
        citations: m.citations,
        token_usage: m.token_usage,
        error_info: m.error_info,
        reasoning_text: m.reasoning_text,
        routed_from: m.routed_from,
        routing_reason: m.routing_reason,
        tool_calls: m.tool_calls,
        latency_ms: m.latency_ms,
        cost_usd: m.cost_usd,
        status: m.status ?? 'complete',
      }))
    );
  }
  return created;
}

export async function emptyUserTrash(userId: string): Promise<number> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    let removed = 0;
    for (const [id, thread] of mockThreads.entries()) {
      if (thread.user_id === userId && thread.deleted_at) {
        mockThreads.delete(id);
        mockMessages.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  const { data } = await admin
    .from('threads')
    .delete()
    .eq('user_id', userId)
    .not('deleted_at', 'is', null)
    .select('id');
  return data?.length ?? 0;
}

export async function deleteUserThread(
  userId: string,
  threadId: string
): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(threadId)) {
    const existing = mockThreads.get(threadId);
    if (existing && existing.user_id === userId) {
      mockThreads.delete(threadId);
      mockMessages.delete(threadId);
    }
    return;
  }

  const { error } = await admin
    .from('threads')
    .delete()
    .eq('id', threadId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(`Failed to delete thread: ${error.message}`);
  }
}

export async function softDeleteUserThread(
  userId: string,
  threadId: string
): Promise<ThreadRow | null> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(threadId)) {
    const existing = mockThreads.get(threadId);
    if (!existing || existing.user_id !== userId) return null;
    const updated: ThreadRow = { ...existing, deleted_at: now, updated_at: now };
    mockThreads.set(threadId, updated);
    return updated;
  }

  const { data, error } = await admin
    .from('threads')
    .update({ deleted_at: now })
    .eq('id', threadId)
    .eq('user_id', userId)
    .select(THREAD_FULL_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to soft-delete thread: ${error.message}`);
  }
  return data ?? null;
}

export async function restoreUserThread(
  userId: string,
  threadId: string
): Promise<ThreadRow | null> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(threadId)) {
    const existing = mockThreads.get(threadId);
    if (!existing || existing.user_id !== userId) return null;
    const updated: ThreadRow = { ...existing, deleted_at: null, updated_at: now };
    mockThreads.set(threadId, updated);
    return updated;
  }

  const { data, error } = await admin
    .from('threads')
    .update({ deleted_at: null })
    .eq('id', threadId)
    .eq('user_id', userId)
    .select(THREAD_FULL_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to restore thread: ${error.message}`);
  }
  return data ?? null;
}

export async function setThreadShareSettings(params: {
  userId: string;
  threadId: string;
  enabled: boolean;
  includeAttachments?: boolean;
}): Promise<{
  threadId: string;
  shareToken: string | null;
  includeAttachments: boolean;
} | null> {
  const admin = createAdminSupabaseClient();
  const token = params.enabled
    ? crypto.randomUUID().replace(/-/g, '')
    : null;
  const includeAttachments = Boolean(params.includeAttachments);

  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(params.threadId)) {
    const existing = mockThreads.get(params.threadId);
    if (!existing || existing.user_id !== params.userId) return null;
    const nextToken = params.enabled
      ? existing.share_token || token
      : null;
    const updated: ThreadRow = {
      ...existing,
      share_token: nextToken,
      share_include_attachments: includeAttachments,
      updated_at: new Date().toISOString(),
    };
    mockThreads.set(params.threadId, updated);
    return {
      threadId: params.threadId,
      shareToken: nextToken,
      includeAttachments,
    };
  }

  const { data: existingRow } = await admin
    .from('threads')
    .select('id, share_token')
    .eq('id', params.threadId)
    .eq('user_id', params.userId)
    .maybeSingle();

  if (!existingRow) return null;
  const finalToken = params.enabled
    ? existingRow.share_token || token
    : null;

  const { error } = await admin
    .from('threads')
    .update({
      share_token: finalToken,
      share_include_attachments: includeAttachments,
    })
    .eq('id', params.threadId)
    .eq('user_id', params.userId);

  if (error) {
    throw new Error(`Failed to update share settings: ${error.message}`);
  }

  return {
    threadId: params.threadId,
    shareToken: finalToken,
    includeAttachments,
  };
}

export async function getSharedThreadSnapshotByToken(token: string): Promise<{
  title: string;
  sharedAt: string;
  includeAttachments: boolean;
  messages: Array<{
    role: 'user' | 'assistant' | 'system';
    content: string;
    modelId: string | null;
    createdAt: string;
    attachments: AttachmentRef[];
  }>;
} | null> {
  const cleanToken = token.trim();
  if (!cleanToken) return null;

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const found = Array.from(mockThreads.values()).find(
      (t) => t.share_token === cleanToken && !t.deleted_at
    );
    if (!found) return null;
    const includeAttachments = Boolean(found.share_include_attachments);
    const msgs = (mockMessages.get(found.id) ?? []).map((m) => ({
      role: m.role,
      content: m.content,
      modelId: m.model_id,
      createdAt: m.created_at,
      attachments: includeAttachments
        ? ((Array.isArray(m.attachments) ? m.attachments : []) as unknown as AttachmentRef[])
        : [],
    }));
    return {
      title: found.title,
      sharedAt: found.updated_at,
      includeAttachments,
      messages: msgs,
    };
  }

  const { data: threadRow } = await admin
    .from('threads')
    .select('id, title, share_include_attachments, updated_at')
    .eq('share_token', cleanToken)
    .is('deleted_at', null)
    .maybeSingle();

  if (!threadRow) return null;
  const includeAttachments = Boolean(threadRow.share_include_attachments);
  const { data: msgs } = await admin
    .from('messages')
    .select('role, content, model_id, created_at, attachments')
    .eq('thread_id', threadRow.id)
    .order('created_at', { ascending: true })
    .limit(200);

  return {
    title: threadRow.title,
    sharedAt: threadRow.updated_at,
    includeAttachments,
    messages: (msgs ?? []).map((m) => ({
      role: m.role,
      content: m.content,
      modelId: m.model_id,
      createdAt: m.created_at,
      attachments: includeAttachments
        ? ((Array.isArray(m.attachments) ? m.attachments : []) as unknown as AttachmentRef[])
        : [],
    })),
  };
}
