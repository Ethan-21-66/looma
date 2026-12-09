import { NextResponse } from 'next/server';
import { z } from 'zod';
import { DEFAULT_MODEL_ID } from '@/lib/ai/registry';
import {
  chunkDocumentText,
  embedTexts,
  extractTextFromUpload,
  MAX_UPLOAD_BYTES,
  validateUploadFile,
} from '@/lib/ai/rag';
import { requireApiContext } from '@/lib/api/auth-guard';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  createSignedWorkspaceDownloadUrl,
  createSignedWorkspaceUploadUrl,
  downloadWorkspaceStorageFileBytes,
  ensureThreadExists,
  saveDocumentChunks,
  uploadFileToWorkspaceStorage,
} from '@/lib/db/queries';
import {
  sanitizeUploadFilename,
  scanUploadWithSecurityGate,
} from '@/lib/security/upload-guard';
import type { AttachmentRef, UploadSecurityScanReport } from '@/types/ai';

export const maxDuration = 60;

const UPLOAD_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_MOCK_THREAD_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_UPLOAD_FILES = 10;

const SignedUploadSignSchema = z.object({
  action: z.literal('sign'),
  threadId: z.string().max(128).optional(),
  files: z
    .array(
      z.object({
        name: z.string().min(1).max(240),
        type: z.string().max(160).default('application/octet-stream'),
        size: z.number().int().positive().max(MAX_UPLOAD_BYTES),
      })
    )
    .min(1)
    .max(MAX_UPLOAD_FILES),
});

const SignedUploadIndexSchema = z.object({
  action: z.literal('index'),
  threadId: z.string().min(1).max(128),
  files: z
    .array(
      z.object({
        name: z.string().min(1).max(240),
        type: z.string().max(160).default('application/octet-stream'),
        size: z.number().int().positive().max(MAX_UPLOAD_BYTES),
        storagePath: z.string().min(1).max(500),
      })
    )
    .min(1)
    .max(MAX_UPLOAD_FILES),
});

function isValidUploadThreadId(trimmedThreadId: string): boolean {
  if (!trimmedThreadId) return true;
  return !isSupabaseMockMode()
    ? UPLOAD_UUID_REGEX.test(trimmedThreadId)
    : SAFE_MOCK_THREAD_REGEX.test(trimmedThreadId);
}

async function processUploadedBytes(params: {
  userId: string;
  threadId: string;
  safeName: string;
  mimeType: string;
  kind: 'image' | 'document';
  size: number;
  storagePath: string;
  bytes: Uint8Array;
  securityReports: Array<{ fileName: string; report: UploadSecurityScanReport }>;
}): Promise<AttachmentRef> {
  const scan = await scanUploadWithSecurityGate({
    fileName: params.safeName,
    mimeType: params.mimeType,
    bytes: params.bytes,
  });
  if (!scan.allowed) {
    throw new Error(scan.reason ?? `${params.safeName} failed security verification.`);
  }
  params.securityReports.push({
    fileName: params.safeName,
    report: {
      scanned: scan.scanned,
      engine: scan.engine,
      status: scan.status,
      note: scan.note,
    },
  });

  if (params.kind === 'image') {
    const canInlineDataUrl = params.bytes.byteLength <= 2 * 1024 * 1024;
    const base64 = canInlineDataUrl
      ? Buffer.from(params.bytes).toString('base64')
      : null;
    const signedUrl = !canInlineDataUrl
      ? await createSignedWorkspaceDownloadUrl(params.storagePath, 3600)
      : null;
    return {
      name: params.safeName,
      type: params.mimeType,
      storagePath: params.storagePath,
      size: params.size,
      kind: 'image' as const,
      ...(base64
        ? { dataUrl: `data:${params.mimeType};base64,${base64}` }
        : signedUrl
          ? { signedUrl }
          : {}),
    };
  }

  const extractedText = await extractTextFromUpload({
    bytes: params.bytes,
    mimeType: params.mimeType,
  });
  const textChunks = chunkDocumentText(extractedText);
  const embeddings = await embedTexts(
    textChunks,
    params.userId,
    'RETRIEVAL_DOCUMENT'
  );

  const chunkCount = await saveDocumentChunks({
    threadId: params.threadId,
    userId: params.userId,
    fileName: params.safeName,
    filePath: params.storagePath,
    chunks: textChunks.map((content, chunkIdx) => ({
      chunkIndex: chunkIdx,
      content,
      embedding: embeddings[chunkIdx] ?? [],
    })),
  });

  return {
    name: params.safeName,
    type: params.mimeType,
    storagePath: params.storagePath,
    size: params.size,
    kind: 'document' as const,
    chunkCount,
  };
}

export async function POST(req: Request) {
  const ctx = await requireApiContext(req, { bucket: 'upload' });
  if (!ctx.ok) {
    return ctx.response;
  }
  const effectiveUserId = ctx.userId;
  const requestId = ctx.requestId;

  const contentType = req.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    let rawJson: unknown;
    try {
      rawJson = await req.json();
    } catch {
      return jsonErrorResponse({
        code: 'VALIDATION',
        message: 'Invalid JSON upload payload.',
        retryable: false,
        status: 400,
        requestId,
      });
    }

    const signParsed = SignedUploadSignSchema.safeParse(rawJson);
    if (signParsed.success) {
      const trimmedThreadId = signParsed.data.threadId?.trim() ?? '';
      if (!isValidUploadThreadId(trimmedThreadId)) {
        return jsonErrorResponse({
          code: 'VALIDATION',
          message: 'Invalid threadId.',
          retryable: false,
          status: 400,
          requestId,
        });
      }
      const threadId = trimmedThreadId || crypto.randomUUID();
      const validations = signParsed.data.files.map((f) => validateUploadFile(f));
      const firstInvalid = validations.find((v) => !v.ok);
      if (firstInvalid && !firstInvalid.ok) {
        return jsonErrorResponse({
          code: 'VALIDATION',
          message: firstInvalid.error,
          retryable: false,
          status: 400,
          requestId,
        });
      }

      await ensureThreadExists({
        threadId,
        userId: effectiveUserId,
        activeModel: DEFAULT_MODEL_ID,
      });

      const targets = await Promise.all(
        signParsed.data.files.map(async (file, idx) => {
          const validation = validations[idx];
          if (!validation.ok) throw new Error(validation.error);
          const safeName = sanitizeUploadFilename(file.name);
          const signed = await createSignedWorkspaceUploadUrl({
            userId: effectiveUserId,
            threadId,
            fileName: safeName,
          });
          return {
            name: safeName,
            type: validation.mimeType,
            size: file.size,
            kind: validation.kind,
            storagePath: signed.storagePath,
            signedUrl: signed.signedUrl,
            token: signed.token,
            mode: signed.mode,
          };
        })
      );

      return withRequestIdHeader(
        NextResponse.json({
          ok: true,
          mode: targets[0]?.mode ?? 'live',
          threadId,
          targets,
        }),
        requestId
      );
    }

    const indexParsed = SignedUploadIndexSchema.safeParse(rawJson);
    if (indexParsed.success) {
      const trimmedThreadId = indexParsed.data.threadId.trim();
      if (!isValidUploadThreadId(trimmedThreadId)) {
        return jsonErrorResponse({
          code: 'VALIDATION',
          message: 'Invalid threadId.',
          retryable: false,
          status: 400,
          requestId,
        });
      }

      const validations = indexParsed.data.files.map((f) => validateUploadFile(f));
      const firstInvalid = validations.find((v) => !v.ok);
      if (firstInvalid && !firstInvalid.ok) {
        return jsonErrorResponse({
          code: 'VALIDATION',
          message: firstInvalid.error,
          retryable: false,
          status: 400,
          requestId,
        });
      }

      await ensureThreadExists({
        threadId: trimmedThreadId,
        userId: effectiveUserId,
        activeModel: DEFAULT_MODEL_ID,
      });

      const securityReports: Array<{ fileName: string; report: UploadSecurityScanReport }> = [];
      try {
        const attachments = await Promise.all(
          indexParsed.data.files.map(async (file, idx) => {
            const validation = validations[idx];
            if (!validation.ok) throw new Error(validation.error);
            const safeName = sanitizeUploadFilename(file.name);
            const bytes = await downloadWorkspaceStorageFileBytes({
              userId: effectiveUserId,
              storagePath: file.storagePath,
              maxBytes: MAX_UPLOAD_BYTES,
            });
            return processUploadedBytes({
              userId: effectiveUserId,
              threadId: trimmedThreadId,
              safeName,
              mimeType: validation.mimeType,
              kind: validation.kind,
              size: bytes.byteLength,
              storagePath: file.storagePath,
              bytes,
              securityReports,
            });
          })
        );

        return withRequestIdHeader(
          NextResponse.json({
            ok: true,
            threadId: trimmedThreadId,
            attachments,
            securityScan: securityReports[0]?.report ?? null,
            securityReports,
          }),
          requestId
        );
      } catch (err) {
        return jsonErrorResponse({
          code: 'VALIDATION',
          message:
            err instanceof Error
              ? err.message
              : 'Upload failed security or validation check.',
          retryable: false,
          status: 400,
          requestId,
        });
      }
    }

    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Unsupported JSON upload action.',
      retryable: false,
      status: 400,
      requestId,
    });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Expected multipart/form-data payload.',
      retryable: false,
      status: 400,
      requestId,
    });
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
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid threadId.',
      retryable: false,
      status: 400,
      requestId,
    });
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
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'No files provided in upload request.',
      retryable: false,
      status: 400,
      requestId,
    });
  }
  if (fileEntries.length > MAX_UPLOAD_FILES) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: `Maximum ${MAX_UPLOAD_FILES} files per upload request.`,
      retryable: false,
      status: 400,
      requestId,
    });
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
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: firstInvalid.error,
      retryable: false,
      status: 400,
      requestId,
    });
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

        const { storagePath } = await uploadFileToWorkspaceStorage({
          userId: effectiveUserId,
          threadId,
          fileName: safeName,
          contentType: validation.mimeType,
          bytes,
        });

        return processUploadedBytes({
          userId: effectiveUserId,
          threadId,
          safeName,
          mimeType: validation.mimeType,
          kind: validation.kind,
          size: file.size,
          storagePath,
          bytes,
          securityReports,
        });
      })
    );
  } catch (err) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message:
        err instanceof Error
          ? err.message
          : 'Upload failed security or validation check.',
      retryable: false,
      status: 400,
      requestId,
    });
  }

  return withRequestIdHeader(
    NextResponse.json({
      ok: true,
      threadId,
      attachments,
      securityScan: securityReports[0]?.report ?? null,
      securityReports,
    }),
    requestId
  );
}
