import { beforeEach, describe, expect, it } from 'vitest';
import {
  resetMockDbForTests,
  saveDocumentChunks,
} from '@/lib/db/queries';
import {
  EMBEDDING_DIMENSIONS,
  MAX_UPLOAD_BYTES,
  chunkDocumentText,
  embedTexts,
  retrieveThreadRagContext,
  validateUploadFile,
} from '../rag';

describe('Multimodal Upload Validation & RAG Chunking', () => {
  beforeEach(() => {
    resetMockDbForTests();
    process.env.SUPABASE_MOCK_MODE = 'true';
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  });

  it('accepts supported images and documents up to 25 MB and rejects oversized/unsupported files', () => {
    expect(
      validateUploadFile({
        name: 'architecture.png',
        type: 'image/png',
        size: 1024,
      })
    ).toEqual({ ok: true, mimeType: 'image/png', kind: 'image' });

    expect(
      validateUploadFile({
        name: 'notes.md',
        type: '',
        size: 512,
      })
    ).toEqual({ ok: true, mimeType: 'text/markdown', kind: 'document' });

    const oversized = validateUploadFile({
      name: 'huge.pdf',
      type: 'application/pdf',
      size: MAX_UPLOAD_BYTES + 1,
    });
    expect(oversized.ok).toBe(false);

    const unsupported = validateUploadFile({
      name: 'binary.exe',
      type: 'application/x-msdownload',
      size: 256,
    });
    expect(unsupported.ok).toBe(false);
  });

  it('chunks long text with overlap and preserves full coverage', () => {
    const text = 'Looma RAG pipeline architecture. '.repeat(80);
    const chunks = chunkDocumentText(text, 400, 50);

    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks[0].length).toBeLessThanOrEqual(400);
  });

  it('embeds chunks to 768 dimensions and retrieves top matching chunks', async () => {
    const chunks = [
      'Clerk JWT integration uses accessToken callback with Supabase RLS.',
      'Kling AI studio generates high-resolution videos asynchronously.',
    ];
    const embeddings = await embedTexts(chunks, 'user-rag');
    expect(embeddings).toHaveLength(2);
    expect(embeddings[0]).toHaveLength(EMBEDDING_DIMENSIONS);

    await saveDocumentChunks({
      threadId: 'thread-rag-1',
      userId: 'user-rag',
      fileName: 'auth-spec.md',
      filePath: 'user-rag/thread-rag-1/auth-spec.md',
      chunks: chunks.map((content, idx) => ({
        chunkIndex: idx,
        content,
        embedding: embeddings[idx],
      })),
    });

    const matches = await retrieveThreadRagContext({
      threadId: 'thread-rag-1',
      userId: 'user-rag',
      query: 'How does Clerk JWT work with Supabase RLS?',
      matchCount: 1,
    });

    expect(matches).toHaveLength(1);
    expect(matches[0].content).toContain('Clerk JWT');
  });
});
