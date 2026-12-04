import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ensureThreadExists,
  resetMockDbForTests,
  insertRoutingLogAsync,
  saveThreadMessage,
} from '@/lib/db/queries';
import { resetRateLimiterForTests } from '@/lib/security/rate-limit';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import {
  DELETE as presetsDelete,
  GET as presetsGet,
  PATCH as presetsPatch,
  POST as presetsPost,
} from '@/app/api/presets/route';
import {
  DELETE as threadsDelete,
  GET as threadsGet,
  PATCH as threadsPatch,
} from '@/app/api/threads/route';
import {
  GET as shareGet,
  POST as sharePost,
} from '@/app/api/threads/share/route';
import { GET as usageGet } from '@/app/api/usage/route';

describe('Phase 5 & 6 Backend Routes (/api/presets, /api/threads soft-delete/share, /api/usage)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDbForTests();
    resetRateLimiterForTests();
    vi.stubEnv('SUPABASE_MOCK_MODE', 'true');
    mockAuth.mockResolvedValue({ userId: 'phase56-user-1' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('supports CRUD on /api/presets backed by prompt_presets', async () => {
    const createRes = await presetsPost(
      new Request('http://localhost/api/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Architecture Review',
          command: '/arch',
          prompt: 'Review architecture for {{service}} focusing on latency.',
          mode: 'chat',
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      preset: { id: string; title: string; command: string };
    };
    expect(created.preset.title).toBe('Architecture Review');
    expect(created.preset.command).toBe('/arch');

    const patchRes = await presetsPatch(
      new Request('http://localhost/api/presets', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: created.preset.id,
          title: 'Strict Architecture Review',
        }),
      })
    );
    expect(patchRes.status).toBe(200);

    const listRes = await presetsGet();
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as {
      presets: Array<{ id: string; title: string }>;
    };
    expect(listed.presets.some((p) => p.title === 'Strict Architecture Review')).toBe(
      true
    );

    const delRes = await presetsDelete(
      new Request(`http://localhost/api/presets?id=${created.preset.id}`, {
        method: 'DELETE',
      })
    );
    expect(delRes.status).toBe(200);
  });

  it('soft-deletes, restores, and shares threads cleanly via /api/threads and /api/threads/share', async () => {
    const thread = await ensureThreadExists({
      threadId: 'thread-soft-del-1',
      userId: 'phase56-user-1',
      title: 'Release Checklist Thread',
      activeModel: 'gemini-3.8-flash',
    });

    await saveThreadMessage({
      threadId: thread.id,
      userId: 'phase56-user-1',
      role: 'user',
      content: 'Summarize release checklist',
      attachments: [
        {
          name: 'secret-notes.pdf',
          type: 'application/pdf',
          storagePath: 'uploads/secret-notes.pdf',
          size: 1200,
        },
      ],
    });

    const delRes = await threadsDelete(
      new Request(`http://localhost/api/threads?id=${thread.id}`, {
        method: 'DELETE',
      })
    );
    expect(delRes.status).toBe(200);

    const activeList = await (await threadsGet(new Request('http://localhost/api/threads'))).json() as {
      threads: Array<{ id: string }>;
    };
    expect(activeList.threads.some((t) => t.id === thread.id)).toBe(false);

    const restoreRes = await threadsPatch(
      new Request('http://localhost/api/threads', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: thread.id, restore: true }),
      })
    );
    expect(restoreRes.status).toBe(200);

    const shareEnable = await sharePost(
      new Request('http://localhost/api/threads/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: thread.id,
          enabled: true,
          includeAttachments: false,
        }),
      })
    );
    expect(shareEnable.status).toBe(200);
    const sharedInfo = (await shareEnable.json()) as {
      shareToken: string;
      includeAttachments: boolean;
    };
    expect(sharedInfo.shareToken).toBeTruthy();

    const publicSnapshot = await shareGet(
      new Request(`http://localhost/api/threads/share?token=${sharedInfo.shareToken}`)
    );
    expect(publicSnapshot.status).toBe(200);
    const snapshotJson = (await publicSnapshot.json()) as {
      title: string;
      messages: Array<{ attachments?: unknown[] }>;
    };
    expect(snapshotJson.title).toBe('Release Checklist Thread');
    expect(snapshotJson.messages[0]?.attachments ?? []).toHaveLength(0);
  });

  it('aggregates server usage analytics from routing_logs and messages on GET /api/usage', async () => {
    const thread = await ensureThreadExists({
      threadId: 'thread-usage-1',
      userId: 'phase56-user-1',
      title: 'Usage Audit',
      activeModel: 'gemini-3.8-flash',
    });

    await saveThreadMessage({
      threadId: thread.id,
      userId: 'phase56-user-1',
      role: 'assistant',
      content: 'Audit summary',
      modelId: 'gemini-3.8-flash',
      tokenUsage: {
        promptTokens: 1200,
        completionTokens: 400,
        cachedTokens: 300,
        estimatedCostUsd: 0.012,
      },
      costUsd: 0.012,
    });

    await insertRoutingLogAsync({
      userId: 'phase56-user-1',
      threadId: thread.id,
      policy: 'fastest',
      selectedModel: 'gemini-3.8-flash',
      reason: 'Fast summarization task',
      latencyMs: 120,
      inputTokens: 1200,
      outputTokens: 400,
      estimatedCostUsd: 0.012,
      baselineCostUsd: 0.057,
    });

    const res = await usageGet();
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      inputTokens: number;
      outputTokens: number;
      cachedTokens: number;
      monthlySpendUsd: number;
      autoRouteSavingsUsd: number;
      topModels: Array<{ modelId: string }>;
    };
    expect(data.inputTokens).toBeGreaterThanOrEqual(1200);
    expect(data.outputTokens).toBeGreaterThanOrEqual(400);
    expect(data.cachedTokens).toBeGreaterThanOrEqual(300);
    expect(data.monthlySpendUsd).toBeGreaterThanOrEqual(0.012);
    expect(data.autoRouteSavingsUsd).toBeGreaterThanOrEqual(0.045);
    expect(data.topModels.some((m) => m.modelId === 'gemini-3.8-flash')).toBe(true);
  });
});
