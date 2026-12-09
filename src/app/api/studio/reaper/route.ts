import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import {
  getOrCreateRequestId,
  jsonErrorResponse,
  withRequestIdHeader,
} from '@/lib/api/errors';
import { reapStuckStudioJobs } from '@/lib/db/queries';

export const maxDuration = 60;

function hasValidCronSecret(req: Request): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get('authorization') ?? '';
  if (!cronSecret || !authHeader.startsWith('Bearer ')) {
    return false;
  }
  const token = authHeader.slice(7).trim();
  const a = Buffer.from(token);
  const b = Buffer.from(cronSecret);
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

async function handleReaper(req: Request) {
  const requestId = getOrCreateRequestId(req);
  if (!hasValidCronSecret(req)) {
    const ctx = await requireApiContext(req, { bucket: 'studio' });
    if (!ctx.ok) {
      return ctx.response;
    }
  }

  try {
    const url = new URL(req.url);
    const minutesRaw = Number(url.searchParams.get('staleMinutes') ?? 30);
    const staleMinutes =
      Number.isFinite(minutesRaw) && minutesRaw >= 5
        ? Math.min(24 * 60, Math.round(minutesRaw))
        : 30;

    const reapedCount = await reapStuckStudioJobs(staleMinutes);
    return withRequestIdHeader(
      NextResponse.json({ ok: true, reapedCount, staleMinutes }),
      requestId
    );
  } catch (err) {
    return jsonErrorResponse({
      code: 'UPSTREAM_5XX',
      message:
        err instanceof Error ? err.message : 'Failed to reap stuck studio jobs.',
      retryable: true,
      status: 500,
      requestId,
    });
  }
}

export async function GET(req: Request) {
  return handleReaper(req);
}

export async function POST(req: Request) {
  return handleReaper(req);
}
