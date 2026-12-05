import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import { PatchArtifactSchema, UpsertArtifactSchema } from '@/lib/api/contracts';
import {
  getOrCreateRequestId,
  jsonErrorResponse,
  withRequestIdHeader,
} from '@/lib/api/errors';
import {
  getArtifactByShareToken,
  listThreadArtifacts,
  patchArtifactMetadata,
  upsertArtifactWithVersion,
} from '@/lib/db/queries';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const shareToken = url.searchParams.get('shareToken')?.trim();
  const requestId = getOrCreateRequestId(req);

  if (shareToken) {
    const shared = await getArtifactByShareToken(shareToken);
    if (!shared) {
      return jsonErrorResponse({
        code: 'NOT_FOUND',
        message: 'Shared artifact link was not found or has been revoked.',
        retryable: false,
        status: 404,
        requestId,
      });
    }
    return withRequestIdHeader(
      NextResponse.json({
        ok: true,
        artifact: {
          ...shared,
          // Avoid leaking private internal thread identifiers on public share reads
          threadId: 'shared',
        },
      }),
      requestId
    );
  }

  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }

  const threadId = url.searchParams.get('threadId')?.trim();
  if (!threadId) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'threadId or shareToken query parameter is required.',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const artifacts = await listThreadArtifacts(threadId, ctx.userId);
  return withRequestIdHeader(
    NextResponse.json({ ok: true, artifacts }),
    ctx.requestId
  );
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

  const parsed = UpsertArtifactSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid artifact payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const artifact = await upsertArtifactWithVersion({
    id: parsed.data.id,
    threadId: parsed.data.threadId,
    userId: ctx.userId,
    title: parsed.data.title,
    artifactType: parsed.data.artifactType,
    language: parsed.data.language ?? null,
    content: parsed.data.content ?? null,
    mediaUrl: parsed.data.mediaUrl ?? null,
    promptNote: parsed.data.promptNote ?? null,
    versionNumber: parsed.data.versionNumber,
    files: parsed.data.files?.map((f) => ({
      path: f.path,
      language: f.language ?? null,
      content: f.content,
    })),
    activeFilePath: parsed.data.activeFilePath ?? null,
  });

  return withRequestIdHeader(
    NextResponse.json({ ok: true, artifact }),
    ctx.requestId
  );
}

export async function PATCH(req: Request) {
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

  const parsed = PatchArtifactSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid artifact patch payload',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const result = await patchArtifactMetadata({
    artifactId: parsed.data.artifactId,
    userId: ctx.userId,
    shareEnabled: parsed.data.shareEnabled,
    googleDocUrl: parsed.data.googleDocUrl,
    activeFilePath: parsed.data.activeFilePath,
  });

  if (!result.artifact) {
    return jsonErrorResponse({
      code: 'NOT_FOUND',
      message: 'Artifact not found.',
      retryable: false,
      status: 404,
      requestId: ctx.requestId,
    });
  }

  return withRequestIdHeader(
    NextResponse.json({
      ok: true,
      artifact: result.artifact,
      shareToken: result.shareToken,
    }),
    ctx.requestId
  );
}
