import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import { ShareThreadSchema } from '@/lib/api/contracts';
import {
  getOrCreateRequestId,
  jsonErrorResponse,
  withRequestIdHeader,
} from '@/lib/api/errors';
import {
  getSharedThreadSnapshotByToken,
  setThreadShareSettings,
} from '@/lib/db/queries';

export async function GET(req: Request) {
  const requestId = getOrCreateRequestId(req);
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!token.trim()) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Share token required',
      retryable: false,
      status: 400,
      requestId,
    });
  }

  const snapshot = await getSharedThreadSnapshotByToken(token);
  if (!snapshot) {
    return jsonErrorResponse({
      code: 'NOT_FOUND',
      message: 'Shared thread not found or link revoked',
      retryable: false,
      status: 404,
      requestId,
    });
  }
  return withRequestIdHeader(NextResponse.json(snapshot), requestId);
}

export async function POST(req: Request) {
  const [ctx, rawJson] = await Promise.all([
    requireApiContext(req, { bucket: 'default' }),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);

  if (!ctx.ok) {
    return ctx.response;
  }
  if (!rawJson.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid JSON payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsed = ShareThreadSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid share payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const res = await setThreadShareSettings({
    userId: ctx.userId,
    threadId: parsed.data.threadId,
    enabled: parsed.data.enabled,
    includeAttachments: parsed.data.includeAttachments,
  });

  if (!res) {
    return jsonErrorResponse({
      code: 'NOT_FOUND',
      message: 'Thread not found',
      retryable: false,
      status: 404,
      requestId: ctx.requestId,
    });
  }

  return withRequestIdHeader(
    NextResponse.json({ ok: true, ...res }),
    ctx.requestId
  );
}
