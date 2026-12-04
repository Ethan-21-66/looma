import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  getUserProfilePreferences,
  updateUserProfilePreferences,
} from '@/lib/db/queries';

const PatchProfileSchema = z.object({
  defaultModel: z.string().min(1).optional(),
  orchestratorModel: z.string().min(1).optional(),
});

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const effectiveUserId = userId ?? 'local-dev-user';
  const prefs = await getUserProfilePreferences(effectiveUserId);

  return NextResponse.json(prefs, {
    headers: {
      'Cache-Control': 'private, max-age=15, stale-while-revalidate=30',
    },
  });
}

export async function PATCH(req: Request) {
  const [{ userId }, rawJsonResult] = await Promise.all([
    auth(),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);

  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!rawJsonResult.ok) {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = PatchProfileSchema.safeParse(rawJsonResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid profile settings payload', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const effectiveUserId = userId ?? 'local-dev-user';
  const updated = await updateUserProfilePreferences({
    userId: effectiveUserId,
    defaultModel: parsed.data.defaultModel,
    orchestratorModel: parsed.data.orchestratorModel,
  });

  return NextResponse.json(updated);
}
