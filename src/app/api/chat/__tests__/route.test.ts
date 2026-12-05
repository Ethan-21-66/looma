import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMockDbSnapshot, resetMockDbForTests } from '@/lib/db/queries';
import { resetRateLimiterForTests } from '@/lib/security/rate-limit';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import { POST } from '../route';

async function readSseEvents(res: Response) {
  const text = await res.text();
  return text
    .split('\n\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.replace(/^data: /, '')));
}

describe('POST /api/chat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDbForTests();
    resetRateLimiterForTests();
    process.env.SUPABASE_MOCK_MODE = 'true';
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    mockAuth.mockResolvedValue({ userId: 'user-chat-test' });
  });

  it('streams SSE meta, delta, usage, and done events in local dev mode', async () => {
    const req = new Request('http://localhost:3000/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        threadId: 'thread-sse-1',
        modelId: 'gemini-4-hydrogen',
        messages: [{ role: 'user', content: 'Say hello to Looma' }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/event-stream');

    const events = await readSseEvents(res);
    const types = events.map((e) => e.type);

    expect(types[0]).toBe('meta');
    expect(events[0]?.resolvedModel).toBeTruthy();
    expect(typeof events[0]?.startedAt).toBe('number');
    expect(res.headers.get('Cache-Control')).toBe('no-cache, no-transform');
    expect(res.headers.get('X-Accel-Buffering')).toBe('no');
    expect(types).toContain('delta');
    expect(types).toContain('usage');
    expect(types[types.length - 1]).toBe('done');
  });

  it('preserves partial assistant text with status "stopped" when AbortSignal fires mid-stream', async () => {
    const controller = new AbortController();
    const req = new Request('http://localhost:3000/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        threadId: 'thread-abort-persist',
        modelId: 'gemini-4-hydrogen',
        messages: [
          {
            role: 'user',
            content: 'Write a very long multi-paragraph engineering response that will be stopped midway',
          },
        ],
      }),
    });

    const res = await POST(req);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let seenDeltas = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunkText = decoder.decode(value);
      if (chunkText.includes('"type":"delta"')) {
        seenDeltas += 1;
        if (seenDeltas >= 2) {
          controller.abort();
          break;
        }
      }
    }

    await new Promise((r) => setTimeout(r, 80));
    const snapshot = getMockDbSnapshot();
    const stoppedMsg = snapshot.messages.find(
      (m) => m.thread_id === 'thread-abort-persist' && m.role === 'assistant'
    );
    expect(stoppedMsg).toBeDefined();
    expect(stoppedMsg?.status).toBe('stopped');
    expect(stoppedMsg?.content.length).toBeGreaterThan(0);
  });

  it('resolves auto-route to a concrete active model and streams non-empty deltas', async () => {
    const req = new Request('http://localhost:3000/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        threadId: 'thread-auto-1',
        modelId: 'auto-route',
        messages: [{ role: 'user', content: 'Hi' }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const events = await readSseEvents(res);
    const meta = events.find((e) => e.type === 'meta');
    expect(meta?.autoRouted).toBe(true);
    expect(meta?.modelId).not.toBe('auto');
    expect(meta?.modelId).not.toBe('auto-route');
    expect(events.filter((e) => e.type === 'delta').length).toBeGreaterThan(0);
  });

  it('returns 429 when user exceeds request rate limit', async () => {
    for (let i = 0; i < 30; i += 1) {
      const res = await POST(
        new Request('http://localhost:3000/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            threadId: 'thread-rate',
            modelId: 'gemini-3.8-flash',
            messages: [{ role: 'user', content: `Ping ${i}` }],
          }),
        })
      );
      expect(res.status).toBe(200);
      await res.body?.cancel();
    }

    const blocked = await POST(
      new Request('http://localhost:3000/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: 'thread-rate',
          modelId: 'gemini-3.8-flash',
          messages: [{ role: 'user', content: 'Ping 31' }],
        }),
      })
    );

    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBeTruthy();
  });
});
