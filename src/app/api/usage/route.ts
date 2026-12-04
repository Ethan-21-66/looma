import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { isSupabaseMockMode } from '@/lib/db/env';
import { getUserUsageAnalytics } from '@/lib/db/queries';

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const summary = await getUserUsageAnalytics(effectiveUserId);
  return NextResponse.json({ ok: true, ...summary });
}
