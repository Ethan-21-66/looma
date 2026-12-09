import { inflateRawSync } from 'node:zlib';
import { createGoogle, type GoogleEmbeddingModelOptions } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { embedMany } from 'ai';
import { extractText, getDocumentProxy } from 'unpdf';
import {
  type DocumentChunkMatch,
  queryMatchingDocumentChunks,
} from '@/lib/db/queries';
import { resolveProviderApiKey } from './router';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
export const DEFAULT_MAX_PDF_PAGES = 80;
export const DEFAULT_MAX_PDF_EXTRACTED_CHARS = 250_000;
export const EMBEDDING_DIMENSIONS = 768;

export function getPdfExtractionLimits(): { maxPages: number; maxChars: number } {
  const envPages = Number(process.env.LOOMA_MAX_PDF_PAGES ?? DEFAULT_MAX_PDF_PAGES);
  const envChars = Number(
    process.env.LOOMA_MAX_PDF_EXTRACTED_CHARS ?? DEFAULT_MAX_PDF_EXTRACTED_CHARS
  );
  return {
    maxPages:
      Number.isFinite(envPages) && envPages > 0
        ? Math.min(500, Math.round(envPages))
        : DEFAULT_MAX_PDF_PAGES,
    maxChars:
      Number.isFinite(envChars) && envChars > 0
        ? Math.min(2_000_000, Math.round(envChars))
        : DEFAULT_MAX_PDF_EXTRACTED_CHARS,
  };
}
export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  DOCX_MIME_TYPE,
  'text/csv',
  'text/plain',
  'text/markdown',
]);

const CODE_FILE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.json',
  '.sql',
  '.css',
  '.html',
  '.htm',
  '.yml',
  '.yaml',
  '.sh',
  '.bash',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.xml',
  '.toml',
  '.env',
  '.log',
];

const EXTENSION_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.docx': DOCX_MIME_TYPE,
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  ...Object.fromEntries(CODE_FILE_EXTENSIONS.map((ext) => [ext, 'text/plain'])),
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
      error: `Unsupported file type for ${params.name}. Allowed: PNG, JPEG, WEBP, PDF, DOCX, CSV, TXT, MD, and code files.`,
    };
  }

  return {
    ok: true,
    mimeType,
    kind: ALLOWED_IMAGE_MIME_TYPES.has(mimeType) ? 'image' : 'document',
  };
}

function extractZipEntryText(bytes: Uint8Array, targetEntry: string): string | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  const decoder = new TextDecoder('utf-8');

  while (pos + 30 <= bytes.length) {
    if (view.getUint32(pos, true) !== 0x04034b50) {
      break;
    }
    const compression = view.getUint16(pos + 8, true);
    const compressedSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const nameStart = pos + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (dataStart + compressedSize > bytes.length) break;

    const entryName = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const entryData = bytes.subarray(dataStart, dataStart + compressedSize);
    pos = dataStart + compressedSize;

    if (entryName === targetEntry) {
      const rawBytes =
        compression === 0
          ? entryData
          : compression === 8
            ? new Uint8Array(inflateRawSync(entryData))
            : null;
      return rawBytes ? decoder.decode(rawBytes) : null;
    }
  }
  return null;
}

function extractDocxPlainText(bytes: Uint8Array): string {
  const xml = extractZipEntryText(bytes, 'word/document.xml');
  if (!xml) return '';
  return xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractTextFromUpload(params: {
  bytes: Uint8Array;
  mimeType: string;
}): Promise<string> {
  if (params.mimeType === 'application/pdf') {
    const { maxPages, maxChars } = getPdfExtractionLimits();
    const pdf = await getDocumentProxy(new Uint8Array(params.bytes));
    try {
      const { text } = await extractText(pdf, { mergePages: false });
      const pages = Array.isArray(text) ? text : [String(text ?? '')];
      const totalPages = pages.length;
      const slicedPages = pages.slice(0, maxPages);
      let combined = slicedPages.join('\n\n').trim();
      const pageTruncated = totalPages > maxPages;
      const charTruncated = combined.length > maxChars;
      if (charTruncated) {
        combined = combined.slice(0, maxChars).trim();
      }
      if (pageTruncated || charTruncated) {
        combined = `${combined}\n\n[Truncated PDF extraction: processed ${slicedPages.length}/${totalPages} pages, ${combined.length} chars cap ${maxChars}]`;
      }
      return combined;
    } finally {
      await pdf.loadingTask.destroy();
    }
  }

  if (params.mimeType === DOCX_MIME_TYPE) {
    return extractDocxPlainText(params.bytes);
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

export type EmbeddingMode =
  | 'semantic-gemini'
  | 'semantic-openai'
  | 'keyword-fallback';

export async function embedTextsWithMeta(
  texts: string[],
  userId?: string | null,
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' = 'RETRIEVAL_DOCUMENT'
): Promise<{ embeddings: number[][]; mode: EmbeddingMode }> {
  if (texts.length === 0) {
    return { embeddings: [], mode: 'keyword-fallback' };
  }

  const [geminiKey, openaiKey] = await Promise.all([
    resolveProviderApiKey('gemini', userId),
    resolveProviderApiKey('openai', userId),
  ]);

  if (geminiKey) {
    try {
      const google = createGoogle({ apiKey: geminiKey.apiKey });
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
      return { embeddings, mode: 'semantic-gemini' };
    } catch (err) {
      console.warn('Gemini embedding failed, checking OpenAI/fallback:', err);
    }
  }

  if (openaiKey) {
    try {
      const openai = createOpenAI({ apiKey: openaiKey.apiKey });
      const { embeddings } = await embedMany({
        model: openai.embedding('text-embedding-3-small'),
        values: texts,
        providerOptions: {
          openai: {
            dimensions: EMBEDDING_DIMENSIONS,
          },
        },
      });
      return { embeddings, mode: 'semantic-openai' };
    } catch (err) {
      console.warn('OpenAI embedding failed, using deterministic fallback:', err);
    }
  }

  return {
    embeddings: texts.map((t) => createDeterministicEmbedding(t)),
    mode: 'keyword-fallback',
  };
}

export async function embedTexts(
  texts: string[],
  userId?: string | null,
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' = 'RETRIEVAL_DOCUMENT'
): Promise<number[][]> {
  const { embeddings } = await embedTextsWithMeta(texts, userId, taskType);
  return embeddings;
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

function computeLexicalOverlap(query: string, content: string): number {
  const queryTerms = new Set(
    query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2)
  );
  if (queryTerms.size === 0) return 0;
  const contentTerms = new Set(
    content
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
  );
  let hits = 0;
  for (const term of queryTerms) {
    if (contentTerms.has(term)) hits += 1;
  }
  return hits / queryTerms.size;
}

export async function retrieveThreadRagContext(params: {
  threadId: string;
  userId: string;
  query: string;
  matchCount?: number;
}): Promise<DocumentChunkMatch[]> {
  const trimmed = params.query.trim();
  if (!trimmed) return [];

  const desiredCount = params.matchCount ?? 5;
  const { embeddings } = await embedTextsWithMeta(
    [trimmed],
    params.userId,
    'RETRIEVAL_QUERY'
  );
  const queryEmbedding = embeddings[0];
  if (!queryEmbedding) return [];

  const candidates = await queryMatchingDocumentChunks({
    threadId: params.threadId,
    userId: params.userId,
    queryEmbedding,
    matchCount: Math.min(20, desiredCount * 2),
  });

  if (candidates.length <= 1) {
    return candidates;
  }

  // Hybrid vector + lexical reranking so exact identifiers/filenames surface cleanly
  return [...candidates]
    .map((chunk) => {
      const lexical = computeLexicalOverlap(
        trimmed,
        `${chunk.file_name} ${chunk.content}`
      );
      const hybridScore = chunk.similarity * 0.8 + lexical * 0.2;
      return { chunk, hybridScore };
    })
    .sort((a, b) => b.hybridScore - a.hybridScore)
    .slice(0, desiredCount)
    .map((item) => item.chunk);
}
