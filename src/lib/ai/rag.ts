import { createGoogle, type GoogleEmbeddingModelOptions } from '@ai-sdk/google';
import { embedMany } from 'ai';
import { extractText, getDocumentProxy } from 'unpdf';
import {
  type DocumentChunkMatch,
  queryMatchingDocumentChunks,
} from '@/lib/db/queries';
import { resolveProviderApiKey } from './router';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
export const EMBEDDING_DIMENSIONS = 768;

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'text/csv',
  'text/plain',
  'text/markdown',
]);

const EXTENSION_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
};

export function resolveSupportedMimeType(
  fileName: string,
  declaredType: string
): string | null {
  const normalizedType = declaredType.toLowerCase().trim();
  if (
    ALLOWED_IMAGE_MIME_TYPES.has(normalizedType) ||
    ALLOWED_DOCUMENT_MIME_TYPES.has(normalizedType)
  ) {
    return normalizedType;
  }

  const lowerName = fileName.toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  if (dotIdx !== -1) {
    const ext = lowerName.slice(dotIdx);
    const mapped = EXTENSION_TO_MIME[ext];
    if (mapped) return mapped;
  }

  return null;
}

export function validateUploadFile(params: {
  name: string;
  type: string;
  size: number;
}): { ok: true; mimeType: string; kind: 'image' | 'document' } | { ok: false; error: string } {
  if (params.size <= 0) {
    return { ok: false, error: `${params.name} is empty.` };
  }
  if (params.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: `${params.name} exceeds the 25 MB upload limit.`,
    };
  }

  const mimeType = resolveSupportedMimeType(params.name, params.type);
  if (!mimeType) {
    return {
      ok: false,
      error: `Unsupported file type for ${params.name}. Allowed: PNG, JPEG, WEBP, PDF, CSV, TXT, MD.`,
    };
  }

  return {
    ok: true,
    mimeType,
    kind: ALLOWED_IMAGE_MIME_TYPES.has(mimeType) ? 'image' : 'document',
  };
}

export async function extractTextFromUpload(params: {
  bytes: Uint8Array;
  mimeType: string;
}): Promise<string> {
  if (params.mimeType === 'application/pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(params.bytes));
    try {
      const { text } = await extractText(pdf, { mergePages: true });
      return text.trim();
    } finally {
      await pdf.loadingTask.destroy();
    }
  }

  const decoder = new TextDecoder('utf-8');
  return decoder.decode(params.bytes).trim();
}

export function chunkDocumentText(
  text: string,
  chunkSize = 1000,
  overlap = 150
): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= chunkSize) return [normalized];

  const chunks: string[] = [];
  const step = Math.max(100, chunkSize - overlap);
  let start = 0;

  while (start < normalized.length) {
    const end = Math.min(normalized.length, start + chunkSize);
    const slice = normalized.slice(start, end).trim();
    if (slice) {
      chunks.push(slice);
    }
    if (end >= normalized.length) break;
    start += step;
  }

  return chunks;
}

export function createDeterministicEmbedding(
  text: string,
  dimensions = EMBEDDING_DIMENSIONS
): number[] {
  const vec = new Array<number>(dimensions).fill(0);
  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  for (const token of tokens) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i += 1) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const bucket = Math.abs(hash) % dimensions;
    vec[bucket] += 1;
  }

  let norm = 0;
  for (let i = 0; i < dimensions; i += 1) {
    norm += vec[i] * vec[i];
  }
  const denom = Math.sqrt(norm) || 1;
  return vec.map((v) => v / denom);
}

export async function embedTexts(
  texts: string[],
  userId?: string | null,
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' = 'RETRIEVAL_DOCUMENT'
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const resolvedKey = await resolveProviderApiKey('gemini', userId);
  if (!resolvedKey) {
    return texts.map((t) => createDeterministicEmbedding(t));
  }

  try {
    const google = createGoogle({ apiKey: resolvedKey.apiKey });
    const { embeddings } = await embedMany({
      model: google.embedding('gemini-embedding-001'),
      values: texts,
      providerOptions: {
        google: {
          outputDimensionality: EMBEDDING_DIMENSIONS,
          taskType,
        } satisfies GoogleEmbeddingModelOptions,
      },
    });
    return embeddings;
  } catch (err) {
    console.warn('Gemini embedding failed, using deterministic fallback:', err);
    return texts.map((t) => createDeterministicEmbedding(t));
  }
}

export function formatRagSystemContext(matches: DocumentChunkMatch[]): string {
  if (matches.length === 0) return '';

  return [
    '<uploaded_document_context>',
    ...matches.map(
      (m, idx) =>
        `[Doc ${idx + 1}: ${m.file_name} (score ${m.similarity.toFixed(2)})]\n${m.content}`
    ),
    '</uploaded_document_context>',
    'Ground your answer in these uploaded document excerpts when relevant.',
  ].join('\n\n');
}

export async function retrieveThreadRagContext(params: {
  threadId: string;
  userId: string;
  query: string;
  matchCount?: number;
}): Promise<DocumentChunkMatch[]> {
  const trimmed = params.query.trim();
  if (!trimmed) return [];

  const [queryEmbedding] = await embedTexts(
    [trimmed],
    params.userId,
    'RETRIEVAL_QUERY'
  );
  if (!queryEmbedding) return [];

  return queryMatchingDocumentChunks({
    threadId: params.threadId,
    userId: params.userId,
    queryEmbedding,
    matchCount: params.matchCount ?? 5,
  });
}
