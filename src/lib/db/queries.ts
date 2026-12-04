import type {
  AttachmentRef,
  CitationRef,
  CustomModelItem,
  CustomProviderItem,
  HandoffLedger,
  TokenUsage,
  WorkspaceItem,
} from '@/types/ai';
import type {
  ApiKeyProvider,
  CustomModelRow,
  CustomProviderRow,
  Database,
  DocumentChunkRow,
  Json,
  MessageRow,
  ProfileRow,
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
import { TtlLruCache } from '@/lib/cache/ttl-cache';
import { decryptApiKey, encryptApiKey } from '@/lib/security/encryption';
import { isSupabaseMockMode } from './env';
import { createAdminSupabaseClient } from './supabase-admin';

const SERVER_CACHE_TTL_MS = 60_000;

export interface ProfilePreferences {
  defaultModel: string;
  orchestratorModel: string;
}

const bootstrapCache = new TtlLruCache<WorkspaceItem[]>({
  maxEntries: 500,
  ttlMs: SERVER_CACHE_TTL_MS,
});
const profilePrefsCache = new TtlLruCache<ProfilePreferences>({
  maxEntries: 500,
  ttlMs: SERVER_CACHE_TTL_MS,
});
const byokKeyCache = new TtlLruCache<string | null>({
  maxEntries: 1000,
  ttlMs: SERVER_CACHE_TTL_MS,
});
const customKeyCache = new TtlLruCache<string | null>({
  maxEntries: 500,
  ttlMs: SERVER_CACHE_TTL_MS,
});
const customProvidersCache = new TtlLruCache<CustomProviderItem[]>({
  maxEntries: 500,
  ttlMs: SERVER_CACHE_TTL_MS,
});

export function invalidateUserBootstrapCache(userId: string): void {
  bootstrapCache.delete(userId);
}

export function invalidateProfilePrefsCache(userId: string): void {
  profilePrefsCache.delete(userId);
}

export function invalidateUserApiKeyCache(
  userId: string,
  provider?: ApiKeyProvider
): void {
  if (provider) {
    byokKeyCache.delete(`${userId}:${provider}`);
  } else {
    byokKeyCache.deleteByPrefix(`${userId}:`);
  }
}

export function invalidateCustomProviderCaches(
  userId: string,
  providerId?: string
): void {
  customProvidersCache.delete(userId);
  if (providerId) {
    customKeyCache.delete(`${userId}:${providerId}`);
  } else {
    customKeyCache.deleteByPrefix(`${userId}:`);
  }
}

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
const THREAD_FULL_COLUMNS =
  'id, workspace_id, user_id, title, mode, active_model, compare_models, handoff_summary, is_pinned, created_at, updated_at';
const WORKSPACE_COLUMNS =
  'id, user_id, name, icon, color, system_prompt, sort_order, created_at, updated_at';
const MESSAGE_COLUMNS =
  'id, thread_id, user_id, role, content, model_id, compare_group_id, is_synthesized, attachments, citations, token_usage, error_info, created_at';
const CUSTOM_PROVIDER_COLUMNS =
  'id, user_id, name, base_url, encrypted_key, iv, auth_tag, key_hint, created_at, updated_at';
const CUSTOM_MODEL_COLUMNS =
  'id, provider_id, user_id, model_slug, display_name, context_window, supports_vision, is_enabled, created_at';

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
  bootstrapCache.clear();
  byokKeyCache.clear();
  customKeyCache.clear();
  customProvidersCache.clear();
}

export function setMockUserApiKeyForTests(
  userId: string,
  provider: ApiKeyProvider,
  apiKey: string
): void {
  const cacheKey = `${userId}:${provider}`;
  mockApiKeys.set(cacheKey, apiKey);
  byokKeyCache.set(cacheKey, apiKey);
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
  const cached = byokKeyCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const mockKey = mockApiKeys.get(cacheKey);
  if (mockKey) {
    byokKeyCache.set(cacheKey, mockKey);
    return mockKey;
  }

  const mockEncrypted = mockEncryptedKeyRows.get(cacheKey);
  if (mockEncrypted && mockEncrypted.is_valid) {
    try {
      const decrypted = decryptApiKey({
        encryptedKey: mockEncrypted.encrypted_key,
        iv: mockEncrypted.iv,
        authTag: mockEncrypted.auth_tag,
      });
      byokKeyCache.set(cacheKey, decrypted);
      return decrypted;
    } catch {
      byokKeyCache.set(cacheKey, null);
      return null;
    }
  }

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    byokKeyCache.set(cacheKey, null);
    return null;
  }

  const { data, error } = await admin
    .from('user_api_keys')
    .select('encrypted_key, iv, auth_tag, is_valid')
    .eq('user_id', userId)
    .eq('provider', provider)
    .maybeSingle();

  if (error || !data || !data.is_valid) {
    byokKeyCache.set(cacheKey, null);
    return null;
  }

  try {
    const decrypted = decryptApiKey({
      encryptedKey: data.encrypted_key,
      iv: data.iv,
      authTag: data.auth_tag,
    });
    byokKeyCache.set(cacheKey, decrypted);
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
    byokKeyCache.set(`${params.userId}:${params.provider}`, params.rawKey);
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

  byokKeyCache.set(`${params.userId}:${params.provider}`, params.rawKey);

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
  invalidateUserApiKeyCache(userId, provider);
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    mockEncryptedKeyRows.delete(`${userId}:${provider}`);
    mockApiKeys.delete(`${userId}:${provider}`);
    return;
  }

  const { error } = await admin
    .from('user_api_keys')
    .delete()
    .eq('user_id', userId)
    .eq('provider', provider);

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
  await ensureUserBootstrap(params.userId);
  const now = new Date().toISOString();
  const threadId = params.threadId ?? crypto.randomUUID();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(threadId)) {
    const existing = mockThreads.get(threadId);
    if (existing) {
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

  const { data: existing } = await admin
    .from('threads')
    .select(THREAD_FULL_COLUMNS)
    .eq('id', threadId)
    .eq('user_id', params.userId)
    .maybeSingle();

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
      workspace_id:
        params.workspaceId && UUID_REGEX.test(params.workspaceId)
          ? params.workspaceId
          : null,
      title: params.title ?? 'New Conversation',
      mode: params.mode ?? 'chat',
      active_model: normalizeModelId(params.activeModel),
    })
    .select(THREAD_FULL_COLUMNS)
    .single();

  if (error || !inserted) {
    throw new Error(`Failed to create thread: ${error?.message ?? 'unknown'}`);
  }

  return inserted;
}

export async function saveThreadMessage(params: {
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
}): Promise<MessageRow> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  const sanitizedAttachments = (params.attachments ?? []).map((att) => ({
    name: att.name,
    type: att.type,
    storagePath: att.storagePath,
    size: att.size,
  }));

  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(params.threadId)) {
    const message: MessageRow = {
      id: crypto.randomUUID(),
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
      created_at: now,
    };
    const existing = mockMessages.get(params.threadId) ?? [];
    mockMessages.set(params.threadId, [...existing, message]);
    return message;
  }

  const { data, error } = await admin
    .from('messages')
    .insert({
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
    })
    .select(MESSAGE_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(`Failed to save message: ${error?.message ?? 'unknown'}`);
  }

  return data;
}

export async function updateThreadModelAndHandoff(params: {
  threadId: string;
  userId: string;
  activeModel: string;
  handoffSummary: HandoffLedger;
}): Promise<void> {
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(params.threadId)) {
    const existing = mockThreads.get(params.threadId);
    if (existing) {
      mockThreads.set(params.threadId, {
        ...existing,
        active_model: params.activeModel,
        handoff_summary: params.handoffSummary as unknown as Json,
        updated_at: new Date().toISOString(),
      });
    }
    return;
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
  const storagePath = `${params.userId}/${params.threadId}/${Date.now()}-${safeName}`;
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

  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(params.threadId)) {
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
            color: '#6366F1',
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
        color: '#6366F1',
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
    color: '#6366F1',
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
  invalidateUserBootstrapCache(params.userId);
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
  invalidateUserBootstrapCache(params.userId);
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

  if (error) {
    throw new Error(`Failed to update workspace: ${error.message}`);
  }
  return data ? toWorkspaceItem(data) : null;
}

export async function deleteUserWorkspace(
  userId: string,
  workspaceId: string
): Promise<void> {
  invalidateUserBootstrapCache(userId);
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const existing = mockWorkspaces.get(userId) ?? [];
    mockWorkspaces.set(
      userId,
      existing.filter((ws) => ws.id !== workspaceId)
    );
    return;
  }

  const { error } = await admin
    .from('workspaces')
    .delete()
    .eq('id', workspaceId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(`Failed to delete workspace: ${error.message}`);
  }
}

export async function listUserThreads(
  userId: string,
  options?: { limit?: number; offset?: number; search?: string }
): Promise<ThreadSummary[]> {
  const limit = Math.min(100, Math.max(1, options?.limit ?? 50));
  const offset = Math.max(0, options?.offset ?? 0);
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
    .order('is_pinned', { ascending: false })
    .order('updated_at', { ascending: false })
    .range(offset, offset + limit - 1);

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

  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(params.threadId)) {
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

  const patch: Database['public']['Tables']['threads']['Update'] = {};
  if (params.title !== undefined) patch.title = params.title.trim();
  if (params.isPinned !== undefined) patch.is_pinned = params.isPinned;
  if (params.workspaceId !== undefined) {
    patch.workspace_id =
      params.workspaceId && UUID_REGEX.test(params.workspaceId)
        ? params.workspaceId
        : null;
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

  const [{ data: providers }, { data: models }] = await Promise.all([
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
  invalidateCustomProviderCaches(params.userId);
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
  invalidateCustomProviderCaches(userId, providerId);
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
    return;
  }

  const { error } = await admin
    .from('custom_providers')
    .delete()
    .eq('id', providerId)
    .eq('user_id', userId);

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
  invalidateCustomProviderCaches(params.userId);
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
  invalidateCustomProviderCaches(userId);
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
    return;
  }

  const { error } = await admin
    .from('custom_models')
    .delete()
    .eq('id', rawId)
    .eq('user_id', userId);

  if (error) {
    throw new Error(`Failed to delete custom model: ${error.message}`);
  }
}

export async function getDecryptedCustomProviderKey(
  userId: string,
  providerId: string
): Promise<string | null> {
  const cacheKey = `${userId}:${providerId}`;
  const cached = customKeyCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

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
      customKeyCache.set(cacheKey, null);
      return null;
    }
    const decrypted = decryptApiKey({
      encryptedKey: provider.encrypted_key,
      iv: provider.iv,
      authTag: provider.auth_tag,
    });
    customKeyCache.set(cacheKey, decrypted);
    return decrypted;
  }

  const { data } = await admin
    .from('custom_providers')
    .select('encrypted_key, iv, auth_tag')
    .eq('id', providerId)
    .eq('user_id', userId)
    .maybeSingle();

  if (!data?.encrypted_key || !data.iv || !data.auth_tag) {
    customKeyCache.set(cacheKey, null);
    return null;
  }

  const decrypted = decryptApiKey({
    encryptedKey: data.encrypted_key,
    iv: data.iv,
    authTag: data.auth_tag,
  });
  customKeyCache.set(cacheKey, decrypted);
  return decrypted;
}

export async function getUserProfilePreferences(
  userId: string
): Promise<ProfilePreferences> {
  const cached = profilePrefsCache.get(userId);
  if (cached) {
    return cached;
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
    profilePrefsCache.set(userId, prefs);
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
    profilePrefsCache.set(userId, prefs);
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
  invalidateProfilePrefsCache(params.userId);
  const current = await getUserProfilePreferences(params.userId);
  const nextDefaultModel = params.defaultModel
    ? normalizeModelId(params.defaultModel.trim())
    : current.defaultModel;
  const nextOrchestratorModel = params.orchestratorModel
    ? normalizeModelId(params.orchestratorModel.trim())
    : current.orchestratorModel;

  const admin = createAdminSupabaseClient();
  const now = new Date().toISOString();

  if (!admin || isSupabaseMockMode()) {
    await ensureUserBootstrap(params.userId);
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

  await ensureUserBootstrap(params.userId);
  const { error } = await admin
    .from('profiles')
    .update({
      default_model: nextDefaultModel,
      orchestrator_model: nextOrchestratorModel,
    })
    .eq('id', params.userId);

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
