import type { DocumentChunkRow } from '@/types/database';
import { isSupabaseMockMode } from '../env';
import { createAdminSupabaseClient } from '../supabase-admin';
import { type DocumentChunkMatch, mockDb, UUID_REGEX } from './shared';

const {
  storageFiles: mockStorageFiles,
  documentChunks: mockDocumentChunks,
} = mockDb;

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

export async function createSignedWorkspaceUploadUrl(params: {
  userId: string;
  threadId: string;
  fileName: string;
}): Promise<{
  storagePath: string;
  signedUrl: string | null;
  token: string | null;
  mode: 'live' | 'mocked';
}> {
  const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeThreadSeg = params.threadId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeUserSeg = params.userId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const storagePath = `${safeUserSeg}/${safeThreadSeg}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName}`;
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    return {
      storagePath,
      signedUrl: null,
      token: null,
      mode: 'mocked',
    };
  }

  const { data, error } = await admin.storage
    .from('workspace-uploads')
    .createSignedUploadUrl(storagePath);

  if (error || !data?.signedUrl) {
    throw new Error(
      `Failed to create signed upload URL: ${error?.message ?? 'unknown'}`
    );
  }

  return {
    storagePath,
    signedUrl: data.signedUrl,
    token: data.token ?? null,
    mode: 'live',
  };
}

export async function downloadWorkspaceStorageFileBytes(params: {
  userId: string;
  storagePath: string;
  maxBytes?: number;
}): Promise<Uint8Array> {
  const safeUserSeg = params.userId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const trimmedPath = params.storagePath.replace(/^\/+/, '');
  if (!trimmedPath.startsWith(`${safeUserSeg}/`) || trimmedPath.includes('..')) {
    throw new Error('Forbidden storage path.');
  }

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const mock = mockStorageFiles.get(trimmedPath);
    if (!mock) {
      throw new Error('Uploaded file not found in storage.');
    }
    return mock.bytes;
  }

  const { data, error } = await admin.storage
    .from('workspace-uploads')
    .download(trimmedPath);
  if (error || !data) {
    throw new Error(
      `Failed to download uploaded file: ${error?.message ?? 'not found'}`
    );
  }
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (params.maxBytes && bytes.byteLength > params.maxBytes) {
    throw new Error('Uploaded file exceeds maximum allowed size.');
  }
  return bytes;
}

export async function createSignedWorkspaceDownloadUrl(
  storagePath: string,
  expiresInSeconds = 3600
): Promise<string | null> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode() || !storagePath.trim()) {
    return null;
  }
  try {
    const { data, error } = await admin.storage
      .from('workspace-uploads')
      .createSignedUrl(storagePath, expiresInSeconds);
    if (error) return null;
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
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
    p_user_id: params.userId,
  });

  if (error) {
    console.warn('match_document_chunks RPC failed:', error.message);
    return [];
  }

  return data ?? [];
}

export interface ThreadDocumentChunkRecord {
  id: string;
  file_name: string;
  chunk_index: number;
  content: string;
}

export async function listThreadDocumentChunks(params: {
  threadId: string;
  userId: string;
}): Promise<ThreadDocumentChunkRecord[]> {
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(params.threadId)) {
    return (mockDocumentChunks.get(params.threadId) ?? [])
      .filter((c) => c.user_id === params.userId)
      .sort((a, b) =>
        a.file_name === b.file_name
          ? a.chunk_index - b.chunk_index
          : a.file_name.localeCompare(b.file_name)
      )
      .map((c) => ({
        id: c.id,
        file_name: c.file_name,
        chunk_index: c.chunk_index,
        content: c.content,
      }));
  }

  const { data, error } = await admin
    .from('document_chunks')
    .select('id, file_name, chunk_index, content')
    .eq('thread_id', params.threadId)
    .eq('user_id', params.userId)
    .order('file_name', { ascending: true })
    .order('chunk_index', { ascending: true })
    .limit(200);

  if (error) {
    console.warn('listThreadDocumentChunks failed:', error.message);
    return [];
  }

  return (data ?? []) as ThreadDocumentChunkRecord[];
}
