import type {
  AttachmentRef,
  CitationRef,
  CustomModelItem,
  CustomProviderItem,
  HandoffLedger,
  JudgeModelScore,
  TokenUsage,
  ToolCallRecord,
  WorkspaceItem,
} from '@/types/ai';
import type {
  ApiKeyProvider,
  ArenaEvalRow,
  CustomModelRow,
  CustomProviderRow,
  Database,
  DocumentChunkRow,
  Json,
  MessageRow,
  MessageStatus,
  ProfileRow,
  PromptPresetRow,
  RoutingLogRow,
  StudioJobRow,
  ThreadMode,
  ThreadRow,
  WorkspaceRow,
} from '@/types/database';
import {
  DEFAULT_COMPARE_MODELS,
  DEFAULT_MODEL_ID,
  DEFAULT_ORCHESTRATOR_MODEL_ID,
  normalizeModelId,
} from '@/lib/ai/registry';
import { decryptApiKey, encryptApiKey } from '@/lib/security/encryption';
import {
  bootstrapCache,
  byokKeyCache,
  clearAllRuntimeCaches,
  customKeyCache,
  customProvidersCache,
  invalidateCustomProviderCaches,
  invalidateProfilePrefsCache,
  invalidateUserApiKeyCache,
  invalidateUserBootstrapCache,
  type ProfilePreferences,
  profilePrefsCache,
} from '@/lib/server/runtime-cache';
import { isSupabaseMockMode } from './env';
import { createAdminSupabaseClient } from './supabase-admin';

export type { ProfilePreferences };
export {
  invalidateCustomProviderCaches,
  invalidateProfilePrefsCache,
  invalidateUserApiKeyCache,
  invalidateUserBootstrapCache,
};

export interface ThreadSummary {
  id: string;
  workspace_id: string | null;
  title: string;
  mode: ThreadMode;
  active_model: string;
  is_pinned: boolean;
  updated_at: string;
}

const THREAD_SIDEBAR_COLUMNS =
  'id, workspace_id, title, mode, active_model, is_pinned, updated_at';
const THREAD_CONTEXT_COLUMNS =
  'id, workspace_id, active_model, mode, handoff_summary, system_prompt, pinned_context';
const THREAD_FULL_COLUMNS =
  'id, workspace_id, user_id, title, mode, active_model, compare_models, handoff_summary, is_pinned, created_at, updated_at';
const WORKSPACE_COLUMNS =
  'id, user_id, name, icon, color, system_prompt, sort_order, created_at, updated_at';
const MESSAGE_COLUMNS =
  'id, thread_id, user_id, role, content, model_id, compare_group_id, is_synthesized, attachments, citations, token_usage, error_info, parent_message_id, branch_index, feedback_rating, feedback_reason, reasoning_text, reasoning_ms, routed_from, routing_reason, tool_calls, latency_ms, cost_usd, status, created_at';
const CUSTOM_PROVIDER_COLUMNS =
  'id, user_id, name, base_url, encrypted_key, iv, auth_tag, key_hint, created_at, updated_at';
const CUSTOM_MODEL_COLUMNS =
  'id, provider_id, user_id, model_slug, display_name, context_window, supports_vision, is_enabled, created_at';
const ARENA_EVAL_COLUMNS =
  'id, user_id, thread_id, compare_group_id, blind_mode, winner_model, judge_model, judge_scores, notes, lineup_name, models, created_at';
const ROUTING_LOG_COLUMNS =
  'id, user_id, thread_id, policy, selected_model, reason, latency_ms, input_tokens, output_tokens, estimated_cost_usd, baseline_cost_usd, created_at';
const STUDIO_JOB_COLUMNS =
  'id, user_id, provider, mode, prompt, settings, status, progress, result_url, error_message, cost_usd, created_at, updated_at';
const PROMPT_PRESET_COLUMNS =
  'id, user_id, slash_command, title, prompt_template, preferred_model, mode, variables, sort_order, created_at';

export interface ClerkUserSyncInput {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
}

export interface HealthCheckResult {
  ok: boolean;
  status: 'healthy' | 'degraded';
  database: 'connected' | 'mocked' | 'error';
  mode: 'live' | 'local-fallback';
  message: string;
  timestamp: string;
}

export interface DocumentChunkMatch {
  id: string;
  file_name: string;
  content: string;
  similarity: number;
}

// In-memory mock store used only when SUPABASE_MOCK_MODE=true or Supabase env vars are placeholders
const mockProfiles = new Map<string, ProfileRow>();
const mockWorkspaces = new Map<string, WorkspaceRow[]>();
const mockThreads = new Map<string, ThreadRow>();
const mockMessages = new Map<string, MessageRow[]>();
const mockApiKeys = new Map<string, string>();
const mockEncryptedKeyRows = new Map<
  string,
  {
    provider: ApiKeyProvider;
    encrypted_key: string;
    iv: string;
    auth_tag: string;
    key_hint: string;
    is_valid: boolean;
    updated_at: string;
  }
>();
const mockStorageFiles = new Map<
  string,
  { contentType: string; bytes: Uint8Array }
>();
const mockDocumentChunks = new Map<string, DocumentChunkRow[]>();
const mockCustomProviders = new Map<string, CustomProviderRow[]>();
const mockCustomModels = new Map<string, CustomModelRow[]>();
const mockArenaEvals = new Map<string, ArenaEvalRow[]>();
const mockRoutingLogRows = new Map<string, RoutingLogRow[]>();
const mockStudioJobs = new Map<string, StudioJobRow>();
const mockPromptPresets = new Map<string, PromptPresetRow[]>();

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function resetMockDbForTests(): void {
  mockProfiles.clear();
  mockWorkspaces.clear();
  mockThreads.clear();
  mockMessages.clear();
  mockApiKeys.clear();
  mockEncryptedKeyRows.clear();
  mockStorageFiles.clear();
  mockDocumentChunks.clear();
  mockCustomProviders.clear();
  mockCustomModels.clear();
  mockArenaEvals.clear();
  mockRoutingLogRows.clear();
  mockStudioJobs.clear();
  mockPromptPresets.clear();
  clearAllRuntimeCaches();
}

export function setMockUserApiKeyForTests(
  userId: string,
  provider: ApiKeyProvider,
  apiKey: string
): void {
  const cacheKey = `${userId}:${provider}`;
  mockApiKeys.set(cacheKey, apiKey);
  byokKeyCache.delete(cacheKey);
}

export function getMockDbSnapshot(): {
  profiles: ProfileRow[];
  workspaces: WorkspaceRow[];
  threads: ThreadRow[];
  messages: MessageRow[];
  chunks: DocumentChunkRow[];
} {
  return {
    profiles: Array.from(mockProfiles.values()),
    workspaces: Array.from(mockWorkspaces.values()).flat(),
    threads: Array.from(mockThreads.values()),
    messages: Array.from(mockMessages.values()).flat(),
    chunks: Array.from(mockDocumentChunks.values()).flat(),
  };
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export interface UserApiKeySummary {
  provider: ApiKeyProvider;
  keyHint: string;
  isValid: boolean;
  updatedAt: string;
}

export async function getDecryptedUserApiKey(
  userId: string,
  provider: ApiKeyProvider
): Promise<string | null> {
  const cacheKey = `${userId}:${provider}`;
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const mockKey = mockApiKeys.get(cacheKey);
    if (mockKey) {
      return mockKey;
    }

    const mockEncrypted = mockEncryptedKeyRows.get(cacheKey);
    if (mockEncrypted && mockEncrypted.is_valid) {
      try {
        return decryptApiKey({
          encryptedKey: mockEncrypted.encrypted_key,
          iv: mockEncrypted.iv,
          authTag: mockEncrypted.auth_tag,
        });
      } catch {
        return null;
      }
    }
    return null;
  }

  const cached = byokKeyCache.get(cacheKey);
  if (cached !== undefined) {
    if (cached === null) return null;
    try {
      return decryptApiKey(cached);
    } catch {
      return null;
    }
  }

  const { data, error } = await admin
    .from('user_api_keys')
    .select('encrypted_key, iv, auth_tag, is_valid')
    .eq('user_id', userId)
    .eq('provider', provider)
    .maybeSingle();

  if (error) {
    // Transient Supabase failure: do not negative-cache null
    return null;
  }

  if (!data || !data.is_valid) {
    byokKeyCache.set(cacheKey, null);
    return null;
  }

  const entry = {
    encryptedKey: data.encrypted_key,
    iv: data.iv,
    authTag: data.auth_tag,
  };
  try {
    const decrypted = decryptApiKey(entry);
    byokKeyCache.set(cacheKey, entry);
    return decrypted;
  } catch (err) {
    console.error(`Failed to decrypt BYOK key for ${provider}:`, err);
    return null;
  }
}

export async function listUserApiKeySummaries(
  userId: string
): Promise<UserApiKeySummary[]> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const rows: UserApiKeySummary[] = [];
    for (const [compositeKey, row] of mockEncryptedKeyRows.entries()) {
      if (compositeKey.startsWith(`${userId}:`)) {
        rows.push({
          provider: row.provider,
          keyHint: row.key_hint,
          isValid: row.is_valid,
          updatedAt: row.updated_at,
        });
      }
    }
    return rows;
  }

  const { data, error } = await admin
    .from('user_api_keys')
    .select('provider, key_hint, is_valid, updated_at')
    .eq('user_id', userId);

  if (error || !data) {
    return [];
  }

  return data.map((row) => ({
    provider: row.provider,
    keyHint: row.key_hint,
    isValid: row.is_valid,
    updatedAt: row.updated_at,
  }));
}

export async function upsertUserApiKey(params: {
  userId: string;
  provider: ApiKeyProvider;
  rawKey: string;
}): Promise<UserApiKeySummary> {
  const encrypted = encryptApiKey(params.rawKey);
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  invalidateUserApiKeyCache(params.userId, params.provider);

  if (!admin || isSupabaseMockMode()) {
    mockEncryptedKeyRows.set(`${params.userId}:${params.provider}`, {
      provider: params.provider,
      encrypted_key: encrypted.encryptedKey,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag,
      key_hint: encrypted.keyHint,
      is_valid: true,
      updated_at: now,
    });
    mockApiKeys.delete(`${params.userId}:${params.provider}`);
    byokKeyCache.set(`${params.userId}:${params.provider}`, {
      encryptedKey: encrypted.encryptedKey,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
    });
    return {
      provider: params.provider,
      keyHint: encrypted.keyHint,
      isValid: true,
      updatedAt: now,
    };
  }

  const { error } = await admin.from('user_api_keys').upsert(
    {
      user_id: params.userId,
      provider: params.provider,
      encrypted_key: encrypted.encryptedKey,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag,
      key_hint: encrypted.keyHint,
      is_valid: true,
    },
    { onConflict: 'user_id,provider' }
  );

  if (error) {
    throw new Error(`Failed to store BYOK key: ${error.message}`);
  }

  byokKeyCache.set(`${params.userId}:${params.provider}`, {
    encryptedKey: encrypted.encryptedKey,
    iv: encrypted.iv,
    authTag: encrypted.authTag,
  });

  return {
    provider: params.provider,
    keyHint: encrypted.keyHint,
    isValid: true,
    updatedAt: now,
  };
}

export async function deleteUserApiKey(
  userId: string,
  provider: ApiKeyProvider
): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    mockEncryptedKeyRows.delete(`${userId}:${provider}`);
    mockApiKeys.delete(`${userId}:${provider}`);
    invalidateUserApiKeyCache(userId, provider);
    return;
  }

  const { error } = await admin
    .from('user_api_keys')
    .delete()
    .eq('user_id', userId)
    .eq('provider', provider);

  invalidateUserApiKeyCache(userId, provider);

  if (error) {
    throw new Error(`Failed to delete BYOK key: ${error.message}`);
  }
}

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
}): Promise<MessageRow> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();
  const messageId = params.id ?? crypto.randomUUID();
  const status: MessageStatus = params.status ?? 'complete';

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
      created_at: now,
    };
    const existing = mockMessages.get(params.threadId) ?? [];
    const idx = existing.findIndex((m) => m.id === messageId);
    if (idx !== -1) {
      const next = [...existing];
      next[idx] = { ...existing[idx], ...message };
      mockMessages.set(params.threadId, next);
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

  const { data, error } = await admin
    .from('messages')
    .upsert(
      {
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
      },
      { onConflict: 'id' }
    )
    .select(MESSAGE_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(`Failed to save message: ${error?.message ?? 'unknown'}`);
  }

  return data;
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

export async function uploadFileToWorkspaceStorage(params: {
  userId: string;
  threadId: string;
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
}): Promise<{ storagePath: string; mode: 'live' | 'mocked' }> {
  const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeThreadSeg = params.threadId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeUserSeg = params.userId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const storagePath = `${safeUserSeg}/${safeThreadSeg}/${Date.now()}-${safeName}`;
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    mockStorageFiles.set(storagePath, {
      contentType: params.contentType,
      bytes: params.bytes,
    });
    return { storagePath, mode: 'mocked' };
  }

  const { error } = await admin.storage
    .from('workspace-uploads')
    .upload(storagePath, params.bytes, {
      contentType: params.contentType,
      upsert: false,
    });

  if (error) {
    throw new Error(`Storage upload failed: ${error.message}`);
  }

  return { storagePath, mode: 'live' };
}

export async function saveDocumentChunks(params: {
  threadId: string;
  userId: string;
  fileName: string;
  filePath: string;
  chunks: Array<{ chunkIndex: number; content: string; embedding: number[] }>;
}): Promise<number> {
  if (params.chunks.length === 0) return 0;

  const admin = createAdminSupabaseClient();
  const now = new Date().toISOString();

  if (!admin || isSupabaseMockMode()) {
    const existing = mockDocumentChunks.get(params.threadId) ?? [];
    const created: DocumentChunkRow[] = params.chunks.map((c) => ({
      id: crypto.randomUUID(),
      thread_id: params.threadId,
      user_id: params.userId,
      file_name: params.fileName,
      file_path: params.filePath,
      chunk_index: c.chunkIndex,
      content: c.content,
      embedding: c.embedding,
      created_at: now,
    }));
    mockDocumentChunks.set(params.threadId, [...existing, ...created]);
    return created.length;
  }

  if (!UUID_REGEX.test(params.threadId)) {
    throw new Error('Invalid threadId format.');
  }

  const rows = params.chunks.map((c) => ({
    thread_id: params.threadId,
    user_id: params.userId,
    file_name: params.fileName,
    file_path: params.filePath,
    chunk_index: c.chunkIndex,
    content: c.content,
    embedding: c.embedding,
  }));

  const { error } = await admin.from('document_chunks').insert(rows);
  if (error) {
    throw new Error(`Failed to store document chunks: ${error.message}`);
  }

  return rows.length;
}

export async function queryMatchingDocumentChunks(params: {
  threadId: string;
  userId: string;
  queryEmbedding: number[];
  matchCount?: number;
}): Promise<DocumentChunkMatch[]> {
  const limit = params.matchCount ?? 5;
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(params.threadId)) {
    const chunks = (mockDocumentChunks.get(params.threadId) ?? []).filter(
      (c) => c.user_id === params.userId && Array.isArray(c.embedding)
    );

    return chunks
      .map((chunk) => ({
        id: chunk.id,
        file_name: chunk.file_name,
        content: chunk.content,
        similarity: cosineSimilarity(
          params.queryEmbedding,
          chunk.embedding ?? []
        ),
      }))
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, limit);
  }

  const { data, error } = await admin.rpc('match_document_chunks', {
    p_thread_id: params.threadId,
    p_query_embedding: params.queryEmbedding,
    p_match_count: limit,
  });

  if (error) {
    console.warn('match_document_chunks RPC failed:', error.message);
    return [];
  }

  return data ?? [];
}

export async function upsertProfileAndDefaultWorkspace(
  input: ClerkUserSyncInput,
  options: { ensureDefaultWorkspace: boolean }
): Promise<void> {
  invalidateUserBootstrapCache(input.id);
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const now = new Date().toISOString();
    const existing = mockProfiles.get(input.id);
    mockProfiles.set(input.id, {
      id: input.id,
      email: input.email,
      full_name: input.fullName,
      avatar_url: input.avatarUrl,
      onboarding_completed: existing?.onboarding_completed ?? false,
      default_model: existing?.default_model ?? DEFAULT_MODEL_ID,
      orchestrator_model:
        existing?.orchestrator_model ?? DEFAULT_ORCHESTRATOR_MODEL_ID,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    });

    if (options.ensureDefaultWorkspace) {
      const existingWorkspaces = mockWorkspaces.get(input.id) ?? [];
      if (existingWorkspaces.length === 0) {
        mockWorkspaces.set(input.id, [
          {
            id: `ws-${input.id}-general`,
            user_id: input.id,
            name: 'General',
            icon: 'folder',
            color: '#E04422',
            system_prompt: null,
            sort_order: 0,
            created_at: now,
            updated_at: now,
          },
        ]);
      }
    }
    return;
  }

  const { error: profileError } = await admin.from('profiles').upsert(
    {
      id: input.id,
      email: input.email,
      full_name: input.fullName,
      avatar_url: input.avatarUrl,
    },
    { onConflict: 'id' }
  );

  if (profileError) {
    throw new Error(`Failed to upsert profile: ${profileError.message}`);
  }

  if (options.ensureDefaultWorkspace) {
    const { data: existingWorkspaces, error: wsCheckError } = await admin
      .from('workspaces')
      .select('id')
      .eq('user_id', input.id)
      .limit(1);

    if (wsCheckError) {
      throw new Error(`Failed to check workspaces: ${wsCheckError.message}`);
    }

    if (!existingWorkspaces || existingWorkspaces.length === 0) {
      const { error: wsInsertError } = await admin.from('workspaces').insert({
        user_id: input.id,
        name: 'General',
        icon: 'folder',
        color: '#E04422',
        sort_order: 0,
      });

      if (wsInsertError) {
        throw new Error(
          `Failed to create default workspace: ${wsInsertError.message}`
        );
      }
    }
  }
}

export async function deleteProfileById(userId: string): Promise<void> {
  invalidateUserBootstrapCache(userId);
  invalidateProfilePrefsCache(userId);
  invalidateUserApiKeyCache(userId);
  invalidateCustomProviderCaches(userId);
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    mockProfiles.delete(userId);
    mockWorkspaces.delete(userId);
    return;
  }

  const { error } = await admin.from('profiles').delete().eq('id', userId);
  if (error) {
    throw new Error(`Failed to delete profile: ${error.message}`);
  }
}

export async function checkSupabaseHealth(): Promise<HealthCheckResult> {
  const timestamp = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    return {
      ok: true,
      status: 'healthy',
      database: 'mocked',
      mode: 'local-fallback',
      message: 'Running with local mocked Supabase fallback.',
      timestamp,
    };
  }

  try {
    const { error } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true });

    if (error) {
      return {
        ok: false,
        status: 'degraded',
        database: 'error',
        mode: 'live',
        message: error.message,
        timestamp,
      };
    }

    return {
      ok: true,
      status: 'healthy',
      database: 'connected',
      mode: 'live',
      message: 'Supabase connection verified.',
      timestamp,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'degraded',
      database: 'error',
      mode: 'live',
      message: err instanceof Error ? err.message : 'Unknown database error',
      timestamp,
    };
  }
}

const DEFAULT_WORKSPACE_SEEDS: Array<{
  slug: string;
  name: string;
  icon: string;
  color: string;
  systemPrompt: string;
  sortOrder: number;
}> = [
  {
    slug: 'general',
    name: 'General',
    icon: 'folder',
    color: '#E04422',
    systemPrompt: 'Provide clear, well-structured, concise answers.',
    sortOrder: 0,
  },
  {
    slug: 'engineering',
    name: 'Engineering',
    icon: 'code',
    color: '#10B981',
    systemPrompt:
      'Focus on clean architecture, type-safe production code, edge cases, and verifiable commands.',
    sortOrder: 1,
  },
  {
    slug: 'research',
    name: 'Research',
    icon: 'compass',
    color: '#F59E0B',
    systemPrompt:
      'Prioritize verified facts, compare tradeoffs objectively, and cite sources clearly.',
    sortOrder: 2,
  },
];

function toWorkspaceItem(row: WorkspaceRow): WorkspaceItem {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    color: row.color,
    systemPrompt: row.system_prompt,
    sortOrder: row.sort_order,
  };
}

export async function ensureUserBootstrap(
  userId: string,
  email?: string | null
): Promise<WorkspaceItem[]> {
  const cachedWorkspaces = bootstrapCache.get(userId);
  if (cachedWorkspaces) {
    return cachedWorkspaces;
  }

  const safeEmail = email || `${userId}@local.looma.dev`;
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    if (!mockProfiles.has(userId)) {
      mockProfiles.set(userId, {
        id: userId,
        email: safeEmail,
        full_name: null,
        avatar_url: null,
        onboarding_completed: false,
        default_model: DEFAULT_MODEL_ID,
        orchestrator_model: DEFAULT_ORCHESTRATOR_MODEL_ID,
        created_at: now,
        updated_at: now,
      });
    }
    const existingWs = mockWorkspaces.get(userId) ?? [];
    if (existingWs.length === 0) {
      const seeded: WorkspaceRow[] = DEFAULT_WORKSPACE_SEEDS.map((seed) => ({
        id: `ws-${seed.slug}`,
        user_id: userId,
        name: seed.name,
        icon: seed.icon,
        color: seed.color,
        system_prompt: seed.systemPrompt,
        sort_order: seed.sortOrder,
        created_at: now,
        updated_at: now,
      }));
      mockWorkspaces.set(userId, seeded);
      const items = seeded.map(toWorkspaceItem);
      bootstrapCache.set(userId, items);
      return items;
    }
    const items = existingWs.map(toWorkspaceItem);
    bootstrapCache.set(userId, items);
    return items;
  }

  try {
    const [, { data: existingWs }] = await Promise.all([
      admin.from('profiles').upsert(
        {
          id: userId,
          email: safeEmail,
        },
        { onConflict: 'id', ignoreDuplicates: true }
      ),
      admin
        .from('workspaces')
        .select(WORKSPACE_COLUMNS)
        .eq('user_id', userId)
        .order('sort_order', { ascending: true }),
    ]);

    if (existingWs && existingWs.length > 0) {
      const items = existingWs.map(toWorkspaceItem);
      bootstrapCache.set(userId, items);
      return items;
    }

    const { data: inserted } = await admin
      .from('workspaces')
      .insert(
        DEFAULT_WORKSPACE_SEEDS.map((seed) => ({
          user_id: userId,
          name: seed.name,
          icon: seed.icon,
          color: seed.color,
          system_prompt: seed.systemPrompt,
          sort_order: seed.sortOrder,
        }))
      )
      .select(WORKSPACE_COLUMNS);

    const items = (inserted ?? []).map(toWorkspaceItem);
    if (items.length > 0) {
      bootstrapCache.set(userId, items);
    }
    return items;
  } catch (err) {
    console.warn('ensureUserBootstrap soft-failed:', err);
    return DEFAULT_WORKSPACE_SEEDS.map((seed) => ({
      id: `ws-${seed.slug}`,
      name: seed.name,
      icon: seed.icon,
      color: seed.color,
      systemPrompt: seed.systemPrompt,
      sortOrder: seed.sortOrder,
    }));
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

export async function listCustomProvidersWithModels(
  userId: string
): Promise<CustomProviderItem[]> {
  const cached = customProvidersCache.get(userId);
  if (cached) {
    return cached;
  }

  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const providers = mockCustomProviders.get(userId) ?? [];
    const models = mockCustomModels.get(userId) ?? [];
    const items = providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      baseUrl: provider.base_url,
      keyHint: provider.key_hint,
      hasApiKey: Boolean(provider.encrypted_key),
      models: models
        .filter((m) => m.provider_id === provider.id && m.is_enabled)
        .map((m) => ({
          id: `custom:${m.id}`,
          providerId: provider.id,
          providerName: provider.name,
          baseUrl: provider.base_url,
          modelSlug: m.model_slug,
          displayName: m.display_name,
          contextWindow: m.context_window,
          supportsVision: m.supports_vision,
          isEnabled: m.is_enabled,
          hasApiKey: Boolean(provider.encrypted_key),
        })),
    }));
    customProvidersCache.set(userId, items);
    return items;
  }

  const [{ data: providers, error: providersErr }, { data: models, error: modelsErr }] =
    await Promise.all([
      admin
        .from('custom_providers')
        .select(CUSTOM_PROVIDER_COLUMNS)
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
      admin
        .from('custom_models')
        .select(CUSTOM_MODEL_COLUMNS)
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
    ]);

  if (providersErr || modelsErr) {
    return [];
  }

  const safeProviders = providers ?? [];
  const safeModels = models ?? [];

  const items = safeProviders.map((provider) => ({
    id: provider.id,
    name: provider.name,
    baseUrl: provider.base_url,
    keyHint: provider.key_hint,
    hasApiKey: Boolean(provider.encrypted_key),
    models: safeModels
      .filter((m) => m.provider_id === provider.id && m.is_enabled)
      .map((m) => ({
        id: `custom:${m.id}`,
        providerId: provider.id,
        providerName: provider.name,
        baseUrl: provider.base_url,
        modelSlug: m.model_slug,
        displayName: m.display_name,
        contextWindow: m.context_window,
        supportsVision: m.supports_vision,
        isEnabled: m.is_enabled,
        hasApiKey: Boolean(provider.encrypted_key),
      })),
  }));
  customProvidersCache.set(userId, items);
  return items;
}

export async function createCustomProvider(params: {
  userId: string;
  name: string;
  baseUrl: string;
  rawApiKey?: string;
}): Promise<CustomProviderItem> {
  await ensureUserBootstrap(params.userId);
  const now = new Date().toISOString();
  const encrypted =
    params.rawApiKey && params.rawApiKey.trim().length > 0
      ? encryptApiKey(params.rawApiKey.trim())
      : null;

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const existing = mockCustomProviders.get(params.userId) ?? [];
    const created: CustomProviderRow = {
      id: crypto.randomUUID(),
      user_id: params.userId,
      name: params.name.trim(),
      base_url: params.baseUrl,
      encrypted_key: encrypted?.encryptedKey ?? null,
      iv: encrypted?.iv ?? null,
      auth_tag: encrypted?.authTag ?? null,
      key_hint: encrypted?.keyHint ?? null,
      created_at: now,
      updated_at: now,
    };
    mockCustomProviders.set(params.userId, [...existing, created]);
    invalidateCustomProviderCaches(params.userId, created.id);
    return {
      id: created.id,
      name: created.name,
      baseUrl: created.base_url,
      keyHint: created.key_hint,
      hasApiKey: Boolean(created.encrypted_key),
      models: [],
    };
  }

  const { data, error } = await admin
    .from('custom_providers')
    .insert({
      user_id: params.userId,
      name: params.name.trim(),
      base_url: params.baseUrl,
      encrypted_key: encrypted?.encryptedKey ?? null,
      iv: encrypted?.iv ?? null,
      auth_tag: encrypted?.authTag ?? null,
      key_hint: encrypted?.keyHint ?? null,
    })
    .select(CUSTOM_PROVIDER_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to save custom provider: ${error?.message ?? 'unknown'}`
    );
  }

  invalidateCustomProviderCaches(params.userId, data.id);

  return {
    id: data.id,
    name: data.name,
    baseUrl: data.base_url,
    keyHint: data.key_hint,
    hasApiKey: Boolean(data.encrypted_key),
    models: [],
  };
}

export async function deleteCustomProvider(
  userId: string,
  providerId: string
): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const providers = mockCustomProviders.get(userId) ?? [];
    mockCustomProviders.set(
      userId,
      providers.filter((p) => p.id !== providerId)
    );
    const models = mockCustomModels.get(userId) ?? [];
    mockCustomModels.set(
      userId,
      models.filter((m) => m.provider_id !== providerId)
    );
    invalidateCustomProviderCaches(userId, providerId);
    return;
  }

  const { error } = await admin
    .from('custom_providers')
    .delete()
    .eq('id', providerId)
    .eq('user_id', userId);

  invalidateCustomProviderCaches(userId, providerId);

  if (error) {
    throw new Error(`Failed to delete custom provider: ${error.message}`);
  }
}

export async function createCustomModel(params: {
  userId: string;
  providerId: string;
  modelSlug: string;
  displayName: string;
  contextWindow?: number;
  supportsVision?: boolean;
}): Promise<CustomModelItem> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const providers = mockCustomProviders.get(params.userId) ?? [];
    const provider = providers.find((p) => p.id === params.providerId);
    if (!provider) {
      throw new Error('Custom provider not found.');
    }
    const existing = mockCustomModels.get(params.userId) ?? [];
    const created: CustomModelRow = {
      id: crypto.randomUUID(),
      provider_id: provider.id,
      user_id: params.userId,
      model_slug: params.modelSlug.trim(),
      display_name: params.displayName.trim(),
      context_window: params.contextWindow ?? 128_000,
      supports_vision: Boolean(params.supportsVision),
      is_enabled: true,
      created_at: now,
    };
    mockCustomModels.set(params.userId, [...existing, created]);
    invalidateCustomProviderCaches(params.userId);
    return {
      id: `custom:${created.id}`,
      providerId: provider.id,
      providerName: provider.name,
      baseUrl: provider.base_url,
      modelSlug: created.model_slug,
      displayName: created.display_name,
      contextWindow: created.context_window,
      supportsVision: created.supports_vision,
      isEnabled: true,
      hasApiKey: Boolean(provider.encrypted_key),
    };
  }

  const { data: provider } = await admin
    .from('custom_providers')
    .select(CUSTOM_PROVIDER_COLUMNS)
    .eq('id', params.providerId)
    .eq('user_id', params.userId)
    .maybeSingle();

  if (!provider) {
    throw new Error('Custom provider not found.');
  }

  const { data, error } = await admin
    .from('custom_models')
    .insert({
      provider_id: provider.id,
      user_id: params.userId,
      model_slug: params.modelSlug.trim(),
      display_name: params.displayName.trim(),
      context_window: params.contextWindow ?? 128_000,
      supports_vision: Boolean(params.supportsVision),
      is_enabled: true,
    })
    .select(CUSTOM_MODEL_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to add custom model: ${error?.message ?? 'unknown'}`
    );
  }

  invalidateCustomProviderCaches(params.userId);

  return {
    id: `custom:${data.id}`,
    providerId: provider.id,
    providerName: provider.name,
    baseUrl: provider.base_url,
    modelSlug: data.model_slug,
    displayName: data.display_name,
    contextWindow: data.context_window,
    supportsVision: data.supports_vision,
    isEnabled: data.is_enabled,
    hasApiKey: Boolean(provider.encrypted_key),
  };
}

export async function deleteCustomModel(
  userId: string,
  modelIdOrPrefixed: string
): Promise<void> {
  const rawId = modelIdOrPrefixed.startsWith('custom:')
    ? modelIdOrPrefixed.slice(7)
    : modelIdOrPrefixed;
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const models = mockCustomModels.get(userId) ?? [];
    mockCustomModels.set(
      userId,
      models.filter((m) => m.id !== rawId)
    );
    invalidateCustomProviderCaches(userId);
    return;
  }

  const { error } = await admin
    .from('custom_models')
    .delete()
    .eq('id', rawId)
    .eq('user_id', userId);

  invalidateCustomProviderCaches(userId);

  if (error) {
    throw new Error(`Failed to delete custom model: ${error.message}`);
  }
}

export async function getDecryptedCustomProviderKey(
  userId: string,
  providerId: string
): Promise<string | null> {
  const cacheKey = `${userId}:${providerId}`;
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const provider = (mockCustomProviders.get(userId) ?? []).find(
      (p) => p.id === providerId
    );
    if (
      !provider?.encrypted_key ||
      !provider.iv ||
      !provider.auth_tag
    ) {
      return null;
    }
    try {
      return decryptApiKey({
        encryptedKey: provider.encrypted_key,
        iv: provider.iv,
        authTag: provider.auth_tag,
      });
    } catch {
      return null;
    }
  }

  const cached = customKeyCache.get(cacheKey);
  if (cached !== undefined) {
    if (cached === null) return null;
    try {
      return decryptApiKey(cached);
    } catch {
      return null;
    }
  }

  const { data, error } = await admin
    .from('custom_providers')
    .select('encrypted_key, iv, auth_tag')
    .eq('id', providerId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    return null;
  }

  if (!data?.encrypted_key || !data.iv || !data.auth_tag) {
    customKeyCache.set(cacheKey, null);
    return null;
  }

  const entry = {
    encryptedKey: data.encrypted_key,
    iv: data.iv,
    authTag: data.auth_tag,
  };
  try {
    const decrypted = decryptApiKey(entry);
    customKeyCache.set(cacheKey, entry);
    return decrypted;
  } catch (err) {
    console.error(`Failed to decrypt custom provider key (${providerId}):`, err);
    return null;
  }
}

export async function getUserProfilePreferences(
  userId: string,
  options?: { bypassCache?: boolean }
): Promise<ProfilePreferences> {
  if (!options?.bypassCache) {
    const cached = profilePrefsCache.get(userId);
    if (cached) {
      return cached;
    }
  }

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const profile = mockProfiles.get(userId);
    const prefs: ProfilePreferences = {
      defaultModel: normalizeModelId(profile?.default_model ?? DEFAULT_MODEL_ID),
      orchestratorModel: normalizeModelId(
        profile?.orchestrator_model ?? DEFAULT_ORCHESTRATOR_MODEL_ID
      ),
    };
    if (!options?.bypassCache) {
      profilePrefsCache.set(userId, prefs);
    }
    return prefs;
  }

  try {
    const { data, error } = await admin
      .from('profiles')
      .select('default_model, orchestrator_model')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      return {
        defaultModel: DEFAULT_MODEL_ID,
        orchestratorModel: DEFAULT_ORCHESTRATOR_MODEL_ID,
      };
    }

    const prefs: ProfilePreferences = {
      defaultModel: normalizeModelId(data?.default_model ?? DEFAULT_MODEL_ID),
      orchestratorModel: normalizeModelId(
        data?.orchestrator_model ?? DEFAULT_ORCHESTRATOR_MODEL_ID
      ),
    };
    if (!options?.bypassCache) {
      profilePrefsCache.set(userId, prefs);
    }
    return prefs;
  } catch {
    return {
      defaultModel: DEFAULT_MODEL_ID,
      orchestratorModel: DEFAULT_ORCHESTRATOR_MODEL_ID,
    };
  }
}

export async function updateUserProfilePreferences(params: {
  userId: string;
  defaultModel?: string;
  orchestratorModel?: string;
}): Promise<ProfilePreferences> {
  const [current] = await Promise.all([
    getUserProfilePreferences(params.userId, { bypassCache: true }),
    ensureUserBootstrap(params.userId),
  ]);
  const nextDefaultModel = params.defaultModel
    ? normalizeModelId(params.defaultModel.trim())
    : current.defaultModel;
  const nextOrchestratorModel = params.orchestratorModel
    ? normalizeModelId(params.orchestratorModel.trim())
    : current.orchestratorModel;

  const admin = createAdminSupabaseClient();
  const now = new Date().toISOString();

  if (!admin || isSupabaseMockMode()) {
    const existing = mockProfiles.get(params.userId);
    if (existing) {
      mockProfiles.set(params.userId, {
        ...existing,
        default_model: nextDefaultModel,
        orchestrator_model: nextOrchestratorModel,
        updated_at: now,
      });
    }
    const updated: ProfilePreferences = {
      defaultModel: nextDefaultModel,
      orchestratorModel: nextOrchestratorModel,
    };
    profilePrefsCache.set(params.userId, updated);
    return updated;
  }

  const { error } = await admin
    .from('profiles')
    .update({
      default_model: nextDefaultModel,
      orchestrator_model: nextOrchestratorModel,
    })
    .eq('id', params.userId);

  invalidateProfilePrefsCache(params.userId);
  if (error) {
    throw new Error(`Failed to update profile preferences: ${error.message}`);
  }

  const updated: ProfilePreferences = {
    defaultModel: nextDefaultModel,
    orchestratorModel: nextOrchestratorModel,
  };
  profilePrefsCache.set(params.userId, updated);
  return updated;
}

export async function insertRoutingLogAsync(params: {
  userId: string;
  threadId?: string | null;
  policy?: string | null;
  selectedModel: string;
  reason?: string | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  baselineCostUsd: number;
}): Promise<void> {
  const admin = createAdminSupabaseClient();
  const safeThreadId =
    params.threadId && UUID_REGEX.test(params.threadId)
      ? params.threadId
      : null;

  if (!admin || isSupabaseMockMode()) {
    const existing = mockRoutingLogRows.get(params.userId) ?? [];
    mockRoutingLogRows.set(params.userId, [
      {
        id: crypto.randomUUID(),
        user_id: params.userId,
        thread_id: safeThreadId,
        policy: params.policy ?? null,
        selected_model: params.selectedModel,
        reason: params.reason ?? null,
        latency_ms: params.latencyMs,
        input_tokens: params.inputTokens,
        output_tokens: params.outputTokens,
        estimated_cost_usd: params.estimatedCostUsd,
        baseline_cost_usd: params.baselineCostUsd,
        created_at: new Date().toISOString(),
      },
      ...existing,
    ].slice(0, 100));
    return;
  }

  try {
    await admin.from('routing_logs').insert({
      user_id: params.userId,
      thread_id: safeThreadId,
      policy: params.policy ?? null,
      selected_model: params.selectedModel,
      reason: params.reason ?? null,
      latency_ms: params.latencyMs,
      input_tokens: params.inputTokens,
      output_tokens: params.outputTokens,
      estimated_cost_usd: params.estimatedCostUsd,
      baseline_cost_usd: params.baselineCostUsd,
    });
  } catch {
    // Non-blocking background metric write (safe before or after SQL migration 0006)
  }
}

export async function listRoutingLogs(
  userId: string,
  limit = 50
): Promise<RoutingLogRow[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return (mockRoutingLogRows.get(userId) ?? []).slice(0, safeLimit);
  }
  try {
    const { data } = await admin
      .from('routing_logs')
      .select(ROUTING_LOG_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(safeLimit);
    return data ?? [];
  } catch {
    return [];
  }
}

export async function saveArenaEval(params: {
  userId: string;
  threadId?: string | null;
  compareGroupId?: string | null;
  blindMode?: boolean;
  winnerModel?: string | null;
  judgeModel?: string | null;
  judgeScores?: JudgeModelScore[];
  notes?: string | null;
  lineupName?: string | null;
  models?: string[];
}): Promise<ArenaEvalRow> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();
  const safeThreadId =
    params.threadId && UUID_REGEX.test(params.threadId) ? params.threadId : null;
  const safeCompareGroupId =
    params.compareGroupId && UUID_REGEX.test(params.compareGroupId)
      ? params.compareGroupId
      : null;

  if (!admin || isSupabaseMockMode()) {
    const row: ArenaEvalRow = {
      id: crypto.randomUUID(),
      user_id: params.userId,
      thread_id: safeThreadId,
      compare_group_id: params.compareGroupId ?? null,
      blind_mode: Boolean(params.blindMode),
      winner_model: params.winnerModel ?? null,
      judge_model: params.judgeModel ?? null,
      judge_scores: (params.judgeScores ?? []) as unknown as Json,
      notes: params.notes ?? null,
      lineup_name: params.lineupName ?? null,
      models: params.models ?? [],
      created_at: now,
    };
    const existing = mockArenaEvals.get(params.userId) ?? [];
    mockArenaEvals.set(params.userId, [row, ...existing].slice(0, 100));
    return row;
  }

  const { data, error } = await admin
    .from('arena_evals')
    .insert({
      user_id: params.userId,
      thread_id: safeThreadId,
      compare_group_id: safeCompareGroupId,
      blind_mode: Boolean(params.blindMode),
      winner_model: params.winnerModel ?? null,
      judge_model: params.judgeModel ?? null,
      judge_scores: (params.judgeScores ?? []) as unknown as Json,
      notes: params.notes ?? null,
      lineup_name: params.lineupName ?? null,
      models: params.models ?? [],
    })
    .select(ARENA_EVAL_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(`Failed to persist arena eval: ${error?.message ?? 'unknown'}`);
  }
  return data;
}

export async function listArenaEvals(
  userId: string,
  limit = 50
): Promise<ArenaEvalRow[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return (mockArenaEvals.get(userId) ?? []).slice(0, safeLimit);
  }
  try {
    const { data } = await admin
      .from('arena_evals')
      .select(ARENA_EVAL_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(safeLimit);
    return data ?? [];
  } catch {
    return [];
  }
}

export async function createStudioJob(params: {
  id?: string;
  userId: string;
  provider?: string;
  mode: 't2i' | 'i2v' | 'i2i';
  prompt: string;
  settings?: Json;
  status?: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress?: number;
  resultUrl?: string | null;
  errorMessage?: string | null;
  costUsd?: number | null;
}): Promise<StudioJobRow> {
  const now = new Date().toISOString();
  const id = params.id ?? crypto.randomUUID();
  const row: StudioJobRow = {
    id,
    user_id: params.userId,
    provider: params.provider ?? 'kling',
    mode: params.mode,
    prompt: params.prompt,
    settings: params.settings ?? {},
    status: params.status ?? 'queued',
    progress: params.progress ?? 0,
    result_url: params.resultUrl ?? null,
    error_message: params.errorMessage ?? null,
    cost_usd: params.costUsd ?? null,
    created_at: now,
    updated_at: now,
  };

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    mockStudioJobs.set(id, row);
    return row;
  }

  const { data, error } = await admin
    .from('studio_jobs')
    .insert({
      id,
      user_id: params.userId,
      provider: row.provider,
      mode: row.mode,
      prompt: row.prompt,
      settings: row.settings,
      status: row.status,
      progress: row.progress,
      result_url: row.result_url,
      error_message: row.error_message,
      cost_usd: row.cost_usd,
    })
    .select(STUDIO_JOB_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(`Failed to create studio job: ${error?.message ?? 'unknown'}`);
  }
  return data;
}

export async function getStudioJobById(
  userId: string,
  jobId: string
): Promise<StudioJobRow | null> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const job = mockStudioJobs.get(jobId);
    if (!job || job.user_id !== userId) return null;
    return job;
  }
  if (!UUID_REGEX.test(jobId)) {
    const job = mockStudioJobs.get(jobId);
    return job && job.user_id === userId ? job : null;
  }
  const { data } = await admin
    .from('studio_jobs')
    .select(STUDIO_JOB_COLUMNS)
    .eq('id', jobId)
    .eq('user_id', userId)
    .maybeSingle();
  return data ?? null;
}

export async function listStudioJobs(
  userId: string,
  limit = 50
): Promise<StudioJobRow[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return Array.from(mockStudioJobs.values())
      .filter((j) => j.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, safeLimit);
  }
  const { data } = await admin
    .from('studio_jobs')
    .select(STUDIO_JOB_COLUMNS)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(safeLimit);
  return data ?? [];
}

export async function updateStudioJob(params: {
  userId: string;
  jobId: string;
  status?: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress?: number;
  resultUrl?: string | null;
  errorMessage?: string | null;
  costUsd?: number | null;
  settings?: Json;
}): Promise<StudioJobRow | null> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(params.jobId)) {
    const existing = mockStudioJobs.get(params.jobId);
    if (!existing || existing.user_id !== params.userId) return null;
    const updated: StudioJobRow = {
      ...existing,
      status: params.status ?? existing.status,
      progress: params.progress ?? existing.progress,
      result_url:
        params.resultUrl !== undefined ? params.resultUrl : existing.result_url,
      error_message:
        params.errorMessage !== undefined
          ? params.errorMessage
          : existing.error_message,
      cost_usd: params.costUsd !== undefined ? params.costUsd : existing.cost_usd,
      settings: params.settings !== undefined ? params.settings : existing.settings,
      updated_at: now,
    };
    mockStudioJobs.set(params.jobId, updated);
    return updated;
  }

  const patch: Database['public']['Tables']['studio_jobs']['Update'] = {
    updated_at: now,
  };
  if (params.status !== undefined) patch.status = params.status;
  if (params.progress !== undefined) patch.progress = params.progress;
  if (params.resultUrl !== undefined) patch.result_url = params.resultUrl;
  if (params.errorMessage !== undefined) patch.error_message = params.errorMessage;
  if (params.costUsd !== undefined) patch.cost_usd = params.costUsd;
  if (params.settings !== undefined) patch.settings = params.settings;

  const { data, error } = await admin
    .from('studio_jobs')
    .update(patch)
    .eq('id', params.jobId)
    .eq('user_id', params.userId)
    .select(STUDIO_JOB_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to update studio job: ${error.message}`);
  }
  return data ?? null;
}

export async function listPromptPresets(
  userId: string
): Promise<PromptPresetRow[]> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return [...(mockPromptPresets.get(userId) ?? [])].sort(
      (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
    );
  }
  const { data } = await admin
    .from('prompt_presets')
    .select(PROMPT_PRESET_COLUMNS)
    .eq('user_id', userId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(100);
  return data ?? [];
}

export async function upsertPromptPreset(params: {
  id?: string;
  userId: string;
  title: string;
  command: string;
  prompt: string;
  mode?: 'chat' | 'compare';
  preferredModel?: string | null;
  sortOrder?: number;
}): Promise<PromptPresetRow> {
  const now = new Date().toISOString();
  const slashCommand = params.command.startsWith('/')
    ? params.command.trim()
    : `/${params.command.trim()}`;
  const id = params.id ?? crypto.randomUUID();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const existingList = mockPromptPresets.get(params.userId) ?? [];
    const existingIdx = existingList.findIndex((p) => p.id === id);
    const row: PromptPresetRow = {
      id,
      user_id: params.userId,
      slash_command: slashCommand,
      title: params.title.trim(),
      prompt_template: params.prompt,
      preferred_model: params.preferredModel ?? null,
      mode: params.mode ?? 'chat',
      variables: [],
      sort_order: params.sortOrder ?? existingList.length,
      created_at:
        existingIdx >= 0 ? existingList[existingIdx].created_at : now,
    };
    const next =
      existingIdx >= 0
        ? existingList.map((p, idx) => (idx === existingIdx ? row : p))
        : [...existingList, row];
    mockPromptPresets.set(params.userId, next);
    return row;
  }

  if (params.id && UUID_REGEX.test(params.id)) {
    const { data: updated, error } = await admin
      .from('prompt_presets')
      .update({
        title: params.title.trim(),
        slash_command: slashCommand,
        prompt_template: params.prompt,
        mode: params.mode ?? 'chat',
        preferred_model: params.preferredModel ?? null,
        ...(typeof params.sortOrder === 'number'
          ? { sort_order: params.sortOrder }
          : {}),
      })
      .eq('id', params.id)
      .eq('user_id', params.userId)
      .select(PROMPT_PRESET_COLUMNS)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to update preset: ${error.message}`);
    }
    if (updated) return updated;
  }

  const { data: inserted, error: insertError } = await admin
    .from('prompt_presets')
    .insert({
      user_id: params.userId,
      title: params.title.trim(),
      slash_command: slashCommand,
      prompt_template: params.prompt,
      mode: params.mode ?? 'chat',
      preferred_model: params.preferredModel ?? null,
      sort_order: params.sortOrder ?? 0,
    })
    .select(PROMPT_PRESET_COLUMNS)
    .single();

  if (insertError || !inserted) {
    throw new Error(
      `Failed to save preset: ${insertError?.message ?? 'unknown'}`
    );
  }
  return inserted;
}

export async function deletePromptPreset(
  userId: string,
  presetId: string
): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(presetId)) {
    const existing = mockPromptPresets.get(userId) ?? [];
    mockPromptPresets.set(
      userId,
      existing.filter((p) => p.id !== presetId)
    );
    return;
  }
  const { error } = await admin
    .from('prompt_presets')
    .delete()
    .eq('id', presetId)
    .eq('user_id', userId);
  if (error) {
    throw new Error(`Failed to delete preset: ${error.message}`);
  }
}

export interface ServerUsageAnalytics {
  dailySpendUsd: number;
  monthlySpendUsd: number;
  totalCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  autoRouteSavingsUsd: number;
  topModels: Array<{
    modelId: string;
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    costUsd: number;
  }>;
  spendByWorkspace: Array<{
    workspaceId: string;
    costUsd: number;
  }>;
}

export async function getUserUsageAnalytics(
  userId: string
): Promise<ServerUsageAnalytics> {
  const nowIso = new Date().toISOString();
  const todayKey = nowIso.slice(0, 10);
  const monthKey = nowIso.slice(0, 7);

  let messagesRows: Array<{
    thread_id: string;
    model_id: string | null;
    token_usage: Json | null;
    cost_usd?: number | null;
    created_at: string;
  }> = [];
  let routingRows: RoutingLogRow[] = [];
  let threadWorkspaceRows: Array<{ id: string; workspace_id: string | null }> =
    [];

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    messagesRows = Array.from(mockMessages.values())
      .flat()
      .filter((m) => m.user_id === userId && m.role === 'assistant');
    routingRows = mockRoutingLogRows.get(userId) ?? [];
    threadWorkspaceRows = Array.from(mockThreads.values())
      .filter((t) => t.user_id === userId)
      .map((t) => ({ id: t.id, workspace_id: t.workspace_id }));
  } else {
    const [msgRes, routeRes, thrRes] = await Promise.all([
      admin
        .from('messages')
        .select('thread_id, model_id, token_usage, cost_usd, created_at')
        .eq('user_id', userId)
        .eq('role', 'assistant')
        .order('created_at', { ascending: false })
        .limit(500),
      admin
        .from('routing_logs')
        .select(ROUTING_LOG_COLUMNS)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(500),
      admin
        .from('threads')
        .select('id, workspace_id')
        .eq('user_id', userId)
        .limit(500),
    ]);
    messagesRows = msgRes.data ?? [];
    routingRows = routeRes.data ?? [];
    threadWorkspaceRows = thrRes.data ?? [];
  }

  const wsByThread = new Map<string, string>();
  for (const t of threadWorkspaceRows) {
    if (t.workspace_id) wsByThread.set(t.id, t.workspace_id);
  }

  let dailySpendUsd = 0;
  let monthlySpendUsd = 0;
  let totalCostUsd = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedTokens = 0;

  const byModel = new Map<
    string,
    {
      modelId: string;
      inputTokens: number;
      outputTokens: number;
      cachedTokens: number;
      costUsd: number;
    }
  >();
  const byWorkspace = new Map<string, number>();

  for (const row of messagesRows) {
    const usage =
      row.token_usage && typeof row.token_usage === 'object'
        ? (row.token_usage as {
            promptTokens?: number;
            completionTokens?: number;
            cachedTokens?: number;
            estimatedCostUsd?: number;
          })
        : null;
    const inTok = Number(usage?.promptTokens ?? 0) || 0;
    const outTok = Number(usage?.completionTokens ?? 0) || 0;
    const cacheTok = Number(usage?.cachedTokens ?? 0) || 0;
    const cost =
      Number(row.cost_usd ?? usage?.estimatedCostUsd ?? 0) || 0;

    inputTokens += inTok;
    outputTokens += outTok;
    cachedTokens += cacheTok;
    totalCostUsd += cost;

    const day = row.created_at.slice(0, 10);
    if (day === todayKey) dailySpendUsd += cost;
    if (day.slice(0, 7) === monthKey) monthlySpendUsd += cost;

    const modelKey = row.model_id ?? 'unknown';
    const existingModel = byModel.get(modelKey) ?? {
      modelId: modelKey,
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      costUsd: 0,
    };
    existingModel.inputTokens += inTok;
    existingModel.outputTokens += outTok;
    existingModel.cachedTokens += cacheTok;
    existingModel.costUsd += cost;
    byModel.set(modelKey, existingModel);

    const wsId = wsByThread.get(row.thread_id) ?? 'default';
    byWorkspace.set(wsId, (byWorkspace.get(wsId) ?? 0) + cost);
  }

  let autoRouteSavingsUsd = 0;
  for (const r of routingRows) {
    const saved = Math.max(
      0,
      (Number(r.baseline_cost_usd) || 0) - (Number(r.estimated_cost_usd) || 0)
    );
    autoRouteSavingsUsd += saved;
  }

  return {
    dailySpendUsd,
    monthlySpendUsd,
    totalCostUsd,
    inputTokens,
    outputTokens,
    cachedTokens,
    autoRouteSavingsUsd,
    topModels: Array.from(byModel.values()).sort(
      (a, b) =>
        b.costUsd - a.costUsd ||
        b.inputTokens + b.outputTokens - (a.inputTokens + a.outputTokens)
    ),
    spendByWorkspace: Array.from(byWorkspace.entries()).map(
      ([workspaceId, costUsd]) => ({ workspaceId, costUsd })
    ),
  };
}
