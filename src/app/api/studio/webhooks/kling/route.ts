import { NextResponse } from 'next/server';
import { verifyKlingWebhookSignature } from '@/lib/ai/kling';
import {
  getOrCreateRequestId,
  jsonErrorResponse,
  withRequestIdHeader,
} from '@/lib/api/errors';
import {
  findStudioJobByExternalTaskId,
  mirrorRemoteMediaToStorage,
  updateStudioJob,
} from '@/lib/db/queries';
import { isPlaceholderValue } from '@/lib/env';
import { scheduleAfter } from '@/lib/telemetry/tracer';
import type { Json } from '@/types/database';

export const maxDuration = 60;

export async function POST(req: Request) {
  const requestId = getOrCreateRequestId(req);
  const rawBody = await req.text().catch(() => '');
  if (!rawBody.trim()) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Empty webhook payload.',
      retryable: false,
      status: 400,
      requestId,
    });
  }

  const signature =
    req.headers.get('x-kling-signature') ?? req.headers.get('x-signature');
  const webhookSecret =
    process.env.KLING_WEBHOOK_SECRET?.trim() ||
    process.env.KLING_SECRET_KEY?.trim();

  if (!webhookSecret || isPlaceholderValue(webhookSecret)) {
    return jsonErrorResponse({
      code: 'KEY_MISSING',
      provider: 'kling',
      message: 'Kling webhook secret is not configured.',
      retryable: false,
      status: 503,
      requestId,
    });
  }

  if (
    !verifyKlingWebhookSignature({
      rawBody,
      signatureHeader: signature,
      secretKey: webhookSecret,
    })
  ) {
    return jsonErrorResponse({
      code: 'AUTH_REQUIRED',
      provider: 'kling',
      message: 'Invalid Kling webhook signature.',
      retryable: false,
      status: 401,
      requestId,
    });
  }

  let payload: {
    task_id?: string;
    task_status?: string;
    task_status_msg?: string;
    task_result?: {
      images?: Array<{ url?: string }>;
      videos?: Array<{ url?: string }>;
    };
  };
  try {
    payload = JSON.parse(rawBody) as typeof payload;
  } catch {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Malformed JSON in webhook payload.',
      retryable: false,
      status: 400,
      requestId,
    });
  }

  const taskId = payload.task_id?.trim();
  if (!taskId) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Missing task_id in Kling webhook.',
      retryable: false,
      status: 400,
      requestId,
    });
  }

  const job = await findStudioJobByExternalTaskId(taskId);
  if (!job) {
    return withRequestIdHeader(
      NextResponse.json({ ok: true, ignored: true, reason: 'job_not_found' }),
      requestId
    );
  }

  const statusMap: Record<string, 'queued' | 'running' | 'done' | 'failed' | 'cancelled'> = {
    submitted: 'queued',
    processing: 'running',
    succeed: 'done',
    failed: 'failed',
    cancelled: 'cancelled',
  };
  const mappedStatus =
    statusMap[(payload.task_status ?? '').toLowerCase()] ?? job.status;
  const resultUrl =
    payload.task_result?.images?.[0]?.url ??
    payload.task_result?.videos?.[0]?.url ??
    job.result_url;

  const existingSettings =
    job.settings && typeof job.settings === 'object'
      ? (job.settings as Record<string, unknown>)
      : {};
  const mediaUrls = [
    ...(payload.task_result?.images ?? []),
    ...(payload.task_result?.videos ?? []),
  ]
    .map((m) => m.url)
    .filter((u): u is string => Boolean(u));

  await updateStudioJob({
    userId: job.user_id,
    jobId: job.id,
    status: mappedStatus,
    progress: mappedStatus === 'done' ? 100 : mappedStatus === 'running' ? 60 : job.progress,
    resultUrl: resultUrl ?? null,
    errorMessage: payload.task_status_msg ?? null,
    settings: {
      ...existingSettings,
      ...(mediaUrls.length > 0 ? { mediaUrls } : {}),
    } as unknown as Json,
  });

  if (mappedStatus === 'done' && resultUrl) {
    const mediaType = job.mode === 'i2v' ? 'video' : 'image';
    scheduleAfter(async () => {
      const mirrored = await mirrorRemoteMediaToStorage({
        userId: job.user_id,
        jobId: job.id,
        remoteUrl: resultUrl,
        mediaType,
      });
      if (mirrored.storagePath) {
        await updateStudioJob({
          userId: job.user_id,
          jobId: job.id,
          storagePath: mirrored.storagePath,
          resultUrl: mirrored.mirroredUrl ?? resultUrl,
        });
      }
    });
  }

  return withRequestIdHeader(
    NextResponse.json({ ok: true, jobId: job.id, status: mappedStatus }),
    requestId
  );
}
