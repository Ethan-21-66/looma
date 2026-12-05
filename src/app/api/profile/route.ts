import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import { PatchProfileSchema } from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';
import {
  deleteAllUserWorkspaceData,
  getUserProfilePreferences,
  updateUserProfilePreferences,
} from '@/lib/db/queries';
import { logger } from '@/lib/telemetry/logger';

export async function GET(req?: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }

  const prefs = await getUserProfilePreferences(ctx.userId);

  return withRequestIdHeader(
    NextResponse.json(prefs, {
      headers: {
        'Cache-Control': 'private, max-age=15, stale-while-revalidate=30',
      },
    }),
    ctx.requestId
  );
}

export async function PATCH(req: Request) {
  const [ctx, rawJsonResult] = await Promise.all([
    requireApiContext(req, { bucket: 'default' }),
    req
      .json()
      .then((data: unknown) => ({ ok: true as const, data }))
      .catch(() => ({ ok: false as const, data: null })),
  ]);

  if (!ctx.ok) {
    return ctx.response;
  }

  if (!rawJsonResult.ok) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid JSON payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const parsed = PatchProfileSchema.safeParse(rawJsonResult.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid profile settings payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const updated = await updateUserProfilePreferences({
    userId: ctx.userId,
    defaultModel: parsed.data.defaultModel,
    orchestratorModel: parsed.data.orchestratorModel,
    privacyMode: parsed.data.privacyMode,
    routingPolicy: parsed.data.routingPolicy,
    budgetCapUsd: parsed.data.budgetCapUsd,
    dailyBudgetCapUsd: parsed.data.dailyBudgetCapUsd,
    onboardingCompleted: parsed.data.onboardingCompleted,
    ambientMotion: parsed.data.ambientMotion,
    reducedMotionOverride: parsed.data.reducedMotionOverride,
    themePreference: parsed.data.themePreference,
  });

  return withRequestIdHeader(NextResponse.json(updated), ctx.requestId);
}

export async function DELETE(req: Request) {
  const ctx = await requireApiContext(req, { bucket: 'default' });
  if (!ctx.ok) {
    return ctx.response;
  }

  await deleteAllUserWorkspaceData(ctx.userId);
  logger.info('profile.workspace_data_deleted', {
    requestId: ctx.requestId,
    userId: ctx.userId,
  });

  return withRequestIdHeader(
    NextResponse.json({ ok: true }),
    ctx.requestId
  );
}
