import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import { withRequestIdHeader } from '@/lib/api/errors';
import { getUserUsageAnalytics } from '@/lib/db/queries';

export async function GET(req?: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }
  const summary = await getUserUsageAnalytics(ctx.userId);
  return withRequestIdHeader(
    NextResponse.json({ ok: true, ...summary }),
    ctx.requestId
  );
}
