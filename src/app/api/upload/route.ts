import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { DEFAULT_MODEL_ID } from '@/lib/ai/registry';
import {
  chunkDocumentText,
  embedTexts,
  extractTextFromUpload,
  validateUploadFile,
} from '@/lib/ai/rag';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  ensureThreadExists,
  saveDocumentChunks,
  uploadFileToWorkspaceStorage,
} from '@/lib/db/queries';
import type { AttachmentRef } from '@/types/ai';

export async function POST(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: 'Expected multipart/form-data payload.' },
      { status: 400 }
    );
  }

  const threadIdRaw = formData.get('threadId');
  const threadId =
    typeof threadIdRaw === 'string' && threadIdRaw.trim().length > 0
      ? threadIdRaw.trim()
      : crypto.randomUUID();

  const fileEntries = formData
    .getAll('files')
    .filter((entry): entry is File => entry instanceof File);

  if (fileEntries.length === 0) {
    const single = formData.get('file');
    if (single instanceof File) {
      fileEntries.push(single);
    }
  }

  if (fileEntries.length === 0) {
    return NextResponse.json(
      { error: 'No files provided in upload request.' },
      { status: 400 }
    );
  }

  await ensureThreadExists({
    threadId,
    userId: effectiveUserId,
    activeModel: DEFAULT_MODEL_ID,
  });

  const attachments: AttachmentRef[] = [];

  for (const file of fileEntries) {
    const validation = validateUploadFile({
      name: file.name,
      type: file.type,
      size: file.size,
    });

    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    const { storagePath } = await uploadFileToWorkspaceStorage({
      userId: effectiveUserId,
      threadId,
      fileName: file.name,
      contentType: validation.mimeType,
      bytes,
    });

    if (validation.kind === 'image') {
      const base64 = Buffer.from(bytes).toString('base64');
      attachments.push({
        name: file.name,
        type: validation.mimeType,
        storagePath,
        size: file.size,
        kind: 'image',
        dataUrl: `data:${validation.mimeType};base64,${base64}`,
      });
    } else {
      const extractedText = await extractTextFromUpload({
        bytes,
        mimeType: validation.mimeType,
      });
      const textChunks = chunkDocumentText(extractedText);
      const embeddings = await embedTexts(
        textChunks,
        effectiveUserId,
        'RETRIEVAL_DOCUMENT'
      );

      const chunkCount = await saveDocumentChunks({
        threadId,
        userId: effectiveUserId,
        fileName: file.name,
        filePath: storagePath,
        chunks: textChunks.map((content, idx) => ({
          chunkIndex: idx,
          content,
          embedding: embeddings[idx] ?? [],
        })),
      });

      attachments.push({
        name: file.name,
        type: validation.mimeType,
        storagePath,
        size: file.size,
        kind: 'document',
        chunkCount,
      });
    }
  }

  return NextResponse.json({
    ok: true,
    threadId,
    attachments,
  });
}
