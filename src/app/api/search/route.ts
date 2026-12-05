import { NextResponse } from 'next/server';
import { searchWebWithTavily } from '@/lib/ai/tavily';
import { requireApiContext } from '@/lib/api/auth-guard';
import { SearchRequestSchema } from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';

export const maxDuration = 60;

export async function POST(req: Request) {
  const [ctx, rawJson] = await Promise.all([
    requireApiContext(req, { bucket: 'search' }),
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

  const parsed = SearchRequestSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid search request',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }

  const result = await searchWebWithTavily({
    query: parsed.data.query,
    userId: ctx.userId,
    maxResults: parsed.data.maxResults,
    demoPreviewMode: parsed.data.demoPreviewMode,
  });

  if (!result.ok) {
    const code = result.errorCode ?? 'UPSTREAM_5XX';
    const status =
      code === 'KEY_MISSING' || code === 'VALIDATION'
        ? 400
        : code === 'TIMEOUT'
          ? 504
          : 502;
    return jsonErrorResponse({
      code,
      message: result.errorMessage ?? 'Web search failed.',
      retryable: code === 'TIMEOUT' || code === 'UPSTREAM_5XX',
      provider: 'tavily',
      status,
      requestId: ctx.requestId,
    });
  }

  return withRequestIdHeader(NextResponse.json(result), ctx.requestId);
}
