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
import { checkRateLimitAsync } from '@/lib/security/rate-limit';
import {
  sanitizeUploadFilename,
  scanUploadWithSecurityGate,
} from '@/lib/security/upload-guard';
import type { AttachmentRef, UploadSecurityScanReport } from '@/types/ai';

const UPLOAD_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_MOCK_THREAD_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_UPLOAD_FILES = 10;

export async function POST(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';

  const limit = await checkRateLimitAsync(`${effectiveUserId}:upload`, {
    maxRequestsPerWindow: 20,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Upload rate limit exceeded. Please wait briefly.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } }
    );
  }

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
  const trimmedThreadId =
    typeof threadIdRaw === 'string' && threadIdRaw.trim().length > 0
      ? threadIdRaw.trim()
      : '';
  const threadId = trimmedThreadId || crypto.randomUUID();

  if (
    trimmedThreadId &&
    (!isSupabaseMockMode()
      ? !UPLOAD_UUID_REGEX.test(trimmedThreadId)
      : !SAFE_MOCK_THREAD_REGEX.test(trimmedThreadId))
  ) {
    return NextResponse.json({ error: 'Invalid threadId.' }, { status: 400 });
  }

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
  if (fileEntries.length > MAX_UPLOAD_FILES) {
    return NextResponse.json(
      { error: `Maximum ${MAX_UPLOAD_FILES} files per upload request.` },
      { status: 400 }
    );
  }

  const validations = fileEntries.map((file) =>
    validateUploadFile({
      name: file.name,
      type: file.type,
      size: file.size,
    })
  );
  const firstInvalid = validations.find((v) => !v.ok);
  if (firstInvalid && !firstInvalid.ok) {
    return NextResponse.json({ error: firstInvalid.error }, { status: 400 });
  }

  await ensureThreadExists({
    threadId,
    userId: effectiveUserId,
    activeModel: DEFAULT_MODEL_ID,
  });

  const securityReports: Array<{ fileName: string; report: UploadSecurityScanReport }> = [];

  let attachments: AttachmentRef[];
  try {
    attachments = await Promise.all(
      fileEntries.map(async (file, idx) => {
        const validation = validations[idx];
        if (!validation.ok) {
          throw new Error(validation.error);
        }

        const safeName = sanitizeUploadFilename(file.name);
        const arrayBuffer = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);

        const scan = await scanUploadWithSecurityGate({
          fileName: safeName,
          mimeType: validation.mimeType,
          bytes,
        });
        if (!scan.allowed) {
          throw new Error(scan.reason ?? `${safeName} failed security verification.`);
        }
        securityReports.push({
          fileName: safeName,
          report: {
            scanned: scan.scanned,
            engine: scan.engine,
            status: scan.status,
            note: scan.note,
          },
        });

        const { storagePath } = await uploadFileToWorkspaceStorage({
          userId: effectiveUserId,
          threadId,
          fileName: safeName,
          contentType: validation.mimeType,
          bytes,
        });

        if (validation.kind === 'image') {
          const base64 = Buffer.from(bytes).toString('base64');
          return {
            name: safeName,
            type: validation.mimeType,
            storagePath,
            size: file.size,
            kind: 'image' as const,
            dataUrl: `data:${validation.mimeType};base64,${base64}`,
          };
        }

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
          fileName: safeName,
          filePath: storagePath,
          chunks: textChunks.map((content, chunkIdx) => ({
            chunkIndex: chunkIdx,
            content,
            embedding: embeddings[chunkIdx] ?? [],
          })),
        });

        return {
          name: safeName,
          type: validation.mimeType,
          storagePath,
          size: file.size,
          kind: 'document' as const,
          chunkCount,
        };
      })
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Upload failed security or validation check.',
      },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    threadId,
    attachments,
    securityScan: securityReports[0]?.report ?? null,
    securityReports,
  });
}
