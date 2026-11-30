import type {
  AttachmentRef,
  CitationRef,
  HandoffLedger,
  TokenUsage,
} from '@/types/ai';
import type {
  ApiKeyProvider,
  DocumentChunkRow,
  Json,
  MessageRow,
  ProfileRow,
  ThreadMode,
  ThreadRow,
  WorkspaceRow,
} from '@/types/database';
import { decryptApiKey, encryptApiKey } from '@/lib/security/encryption';
import { isSupabaseMockMode } from './env';
import { createAdminSupabaseClient } from './supabase-admin';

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
}

export function setMockUserApiKeyForTests(
  userId: string,
  provider: ApiKeyProvider,
  apiKey: string
): void {
  mockApiKeys.set(`${userId}:${provider}`, apiKey);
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
  const mockKey = mockApiKeys.get(`${userId}:${provider}`);
  if (mockKey) return mockKey;

  const mockEncrypted = mockEncryptedKeyRows.get(`${userId}:${provider}`);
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

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return null;
  }

  const { data, error } = await admin
    .from('user_api_keys')
    .select('encrypted_key, iv, auth_tag, is_valid')
    .eq('user_id', userId)
    .eq('provider', provider)
    .maybeSingle();

  if (error || !data || !data.is_valid) {
    return null;
  }

  try {
    return decryptApiKey({
      encryptedKey: data.encrypted_key,
      iv: data.iv,
      authTag: data.auth_tag,
    });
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
  const now = new Date().toISOString();
  const threadId = params.threadId ?? crypto.randomUUID();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(threadId)) {
    const existing = mockThreads.get(threadId);
    if (existing) return existing;

    const created: ThreadRow = {
      id: threadId,
      workspace_id: params.workspaceId ?? null,
      user_id: params.userId,
      title: params.title ?? 'New Conversation',
      mode: params.mode ?? 'chat',
      active_model: params.activeModel,
      compare_models: ['gemini-2.5-pro', 'claude-sonnet-4'],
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
    .select('*')
    .eq('id', threadId)
    .eq('user_id', params.userId)
    .maybeSingle();

  if (existing) return existing;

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
      active_model: params.activeModel,
    })
    .select('*')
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
    .select('*')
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
      default_model: existing?.default_model ?? 'gemini-2.5-pro',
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
