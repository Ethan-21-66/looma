import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  getSharedThreadSnapshotByToken,
  setThreadShareSettings,
} from '@/lib/db/queries';

const ShareThreadSchema = z.object({
  threadId: z.string().min(1),
  enabled: z.boolean(),
  includeAttachments: z.boolean().default(false),
});

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!token.trim()) {
    return NextResponse.json({ error: 'Share token required' }, { status: 400 });
  }

  const snapshot = await getSharedThreadSnapshotByToken(token);
  if (!snapshot) {
    return NextResponse.json(
      { error: 'Shared thread not found or link revoked' },
      { status: 404 }
    );
  }
  return NextResponse.json(snapshot);
}

export async function POST(req: Request) {
  const [{ userId }, rawJson] = await Promise.all([
    auth(),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);

  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!rawJson.ok) {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = ShareThreadSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid share payload', details: parsed.error.message },
      { status: 400 }
    );
  }

  const res = await setThreadShareSettings({
    userId: userId ?? 'local-dev-user',
    threadId: parsed.data.threadId,
    enabled: parsed.data.enabled,
    includeAttachments: parsed.data.includeAttachments,
  });

  if (!res) {
    return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, ...res });
}
