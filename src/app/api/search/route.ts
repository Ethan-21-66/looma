import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { searchWebWithTavily } from '@/lib/ai/tavily';
import { isSupabaseMockMode } from '@/lib/db/env';

const SearchRequestSchema = z.object({
  query: z.string().min(1).max(500),
  maxResults: z.number().int().min(1).max(10).optional(),
});

export async function POST(req: Request) {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body;
  try {
    body = SearchRequestSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Invalid search request',
        details: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 400 }
    );
  }

  const result = await searchWebWithTavily({
    query: body.query,
    userId: userId ?? 'local-dev-user',
    maxResults: body.maxResults,
  });

  return NextResponse.json(result);
}
