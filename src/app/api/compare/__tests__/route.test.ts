import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMockDbSnapshot, resetMockDbForTests } from '@/lib/db/queries';
import { resetRateLimiterForTests } from '@/lib/security/rate-limit';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import { POST } from '../route';

async function readCompareEvents(res: Response) {
  const text = await res.text();
  return text
    .split('\n\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.replace(/^data: /, '')));
}

describe('POST /api/compare', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDbForTests();
    resetRateLimiterForTests();
    process.env.SUPABASE_MOCK_MODE = 'true';
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    mockAuth.mockResolvedValue({ userId: 'user-compare-test' });
  });

  it('streams parallel columns concurrently and saves messages under shared compare_group_id', async () => {
    const req = new Request('http://localhost:3000/api/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        threadId: 'thread-compare-1',
        models: ['gemini-4-carbon', 'claude-sonnet-5-5'],
        tavilyEnabled: true,
        demoPreviewMode: true,
        messages: [{ role: 'user', content: 'Compare Postgres vs SQLite' }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const events = await readCompareEvents(res);
    const metaEvents = events.filter((e) => e.type === 'column-meta');
    const doneColumns = events.filter((e) => e.type === 'column-done');
    const citationEvents = events.filter((e) => e.type === 'citations');

    expect(metaEvents).toHaveLength(2);
    expect(doneColumns).toHaveLength(2);
    expect(citationEvents).toHaveLength(1);
    expect(events[events.length - 1].type).toBe('done');

    const groupIds = new Set(metaEvents.map((e) => e.compareGroupId));
    expect(groupIds.size).toBe(1);

    const snapshot = getMockDbSnapshot();
    const assistantMessages = snapshot.messages.filter(
      (m) => m.role === 'assistant'
    );
    expect(assistantMessages).toHaveLength(2);
    expect(
      assistantMessages.every(
        (m) => m.compare_group_id === metaEvents[0].compareGroupId
      )
    ).toBe(true);
  });

  it('synthesizes column responses and marks message is_synthesized: true', async () => {
    const req = new Request('http://localhost:3000/api/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        threadId: 'thread-compare-1',
        compareGroupId: 'group-abc',
        synthesize: true,
        columnResponses: [
          { modelId: 'gemini-4-carbon', content: 'Use Postgres with pgvector.' },
          { modelId: 'claude-sonnet-5-5', content: 'Use RLS with Clerk JWT.' },
        ],
      }),
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.message.isSynthesized).toBe(true);

    const snapshot = getMockDbSnapshot();
    expect(snapshot.messages.some((m) => m.is_synthesized === true)).toBe(true);
  });

  it('isolates 429 rate-limit failure to one column while keeping other columns streaming', async () => {
    const routerModule = await import('@/lib/ai/router');
    const spy = vi
      .spyOn(routerModule, 'streamWithFallback')
      .mockImplementation(async (opts) => {
        if (opts.requestedModelId === 'claude-sonnet-5-5') {
          throw new Error('429 Too Many Requests');
        }
        return {
          modelId: opts.requestedModelId,
          requestedModelId: opts.requestedModelId,
          provider: 'gemini',
          fallbackUsed: false,
          keySource: 'mock',
          textStream: {
            async *[Symbol.asyncIterator]() {
              yield 'Healthy stream output';
            },
          },
          getUsage: async () => ({
            promptTokens: 12,
            completionTokens: 4,
            estimatedCostUsd: 0.0001,
          }),
        };
      });

    const req = new Request('http://localhost:3000/api/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        threadId: 'thread-partial-429',
        models: ['gemini-4-hydrogen', 'claude-sonnet-5-5'],
        messages: [{ role: 'user', content: 'Test partial failure isolation' }],
      }),
    });

    const res = await POST(req);
    const events = await readCompareEvents(res);
    spy.mockRestore();

    const colDone = events.find(
      (e) => e.type === 'column-done' && e.modelId === 'gemini-4-hydrogen'
    );
    const colErr = events.find(
      (e) => e.type === 'column-error' && e.modelId === 'claude-sonnet-5-5'
    );
    expect(colDone?.columnId).toBeTruthy();
    expect(typeof colDone?.tokens).toBe('number');
    expect(typeof colDone?.costUsd).toBe('number');
    expect(colErr?.columnId).toBeTruthy();
    expect(colErr?.error).toMatch(/too many requests/i);
    expect(colErr?.error).not.toContain('429');
  });
});
