import { NextResponse } from 'next/server';
import { requireApiContext } from '@/lib/api/auth-guard';
import { GoogleDocsExportSchema } from '@/lib/api/contracts';
import { jsonErrorResponse, withRequestIdHeader } from '@/lib/api/errors';

export const maxDuration = 60;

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

  const parsed = GoogleDocsExportSchema.safeParse(rawJson.data);
  if (!parsed.success) {
    return jsonErrorResponse({
      code: 'VALIDATION',
      message: 'Invalid Google Docs export request',
      retryable: false,
      status: 400,
      requestId: ctx.requestId,
    });
  }
  const body = parsed.data;

  const accessToken = process.env.GOOGLE_DOCS_ACCESS_TOKEN;
  if (accessToken && accessToken.length > 20) {
    try {
      const createRes = await fetch('https://docs.googleapis.com/v1/documents', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: body.title }),
        signal: AbortSignal.timeout(8000),
      });

      if (createRes.ok) {
        const created = (await createRes.json()) as { documentId: string };
        await fetch(
          `https://docs.googleapis.com/v1/documents/${created.documentId}:batchUpdate`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              requests: [
                {
                  insertText: {
                    location: { index: 1 },
                    text: body.content,
                  },
                },
              ],
            }),
            signal: AbortSignal.timeout(8000),
          }
        );

        const googleDocUrl = `https://docs.google.com/document/d/${created.documentId}/edit`;
        return withRequestIdHeader(
          NextResponse.json({
            ok: true,
            mode: 'live',
            documentId: created.documentId,
            googleDocUrl,
          }),
          ctx.requestId
        );
      }
    } catch {
      // Fall through cleanly to docs.new URL fallback on transient Google Docs outage
    }
  }

  const docId = `local-doc-${crypto.randomUUID().slice(0, 8)}`;
  return withRequestIdHeader(
    NextResponse.json({
      ok: true,
      mode: 'local-fallback',
      documentId: docId,
      googleDocUrl: `https://docs.new?title=${encodeURIComponent(body.title)}`,
      message:
        'Generated Google Docs export link (set GOOGLE_DOCS_ACCESS_TOKEN for automatic Drive creation).',
    }),
    ctx.requestId
  );
}
