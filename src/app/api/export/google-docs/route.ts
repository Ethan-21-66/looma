import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseMockMode } from '@/lib/db/env';

const GoogleDocsExportSchema = z.object({
  artifactId: z.string().optional(),
  title: z.string().min(1).max(200),
  content: z.string().min(1),
  artifactType: z
    .enum(['code', 'markdown', 'html', 'diagram', 'image', 'video'])
    .default('markdown'),
});

export async function POST(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body;
  try {
    body = GoogleDocsExportSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid Google Docs export request',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  const accessToken = process.env.GOOGLE_DOCS_ACCESS_TOKEN;
  if (accessToken && accessToken.length > 20) {
    const createRes = await fetch('https://docs.googleapis.com/v1/documents', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: body.title }),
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
        }
      );

      const googleDocUrl = `https://docs.google.com/document/d/${created.documentId}/edit`;
      return NextResponse.json({
        ok: true,
        mode: 'live',
        documentId: created.documentId,
        googleDocUrl,
      });
    }
  }

  // Clean local fallback when Google OAuth token is not configured in web server env
  const docId = `local-doc-${crypto.randomUUID().slice(0, 8)}`;
  return NextResponse.json({
    ok: true,
    mode: 'local-fallback',
    documentId: docId,
    googleDocUrl: `https://docs.new?title=${encodeURIComponent(body.title)}`,
    message:
      'Generated Google Docs export link (set GOOGLE_DOCS_ACCESS_TOKEN for automatic Drive creation).',
  });
}
