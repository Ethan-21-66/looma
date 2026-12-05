import { beforeEach, describe, expect, it, vi } from 'vitest';
import { selectModelForIntent, selectSmartRouteModel } from '@/lib/ai/registry';
import {
  cancelMockMediaTask,
  pollKlingTaskStatus,
  resetMockMediaTasksForTests,
  startKlingGeneration,
} from '@/lib/ai/kling';
import { resetMockDbForTests } from '@/lib/db/queries';
import { resetRateLimiterForTests } from '@/lib/security/rate-limit';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import { POST as comparePost } from '@/app/api/compare/route';

async function readCompareEvents(res: Response) {
  const text = await res.text();
  return text
    .split('\n\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.replace(/^data: /, '')));
}

describe('Sprint 2 Smart Routing Policies, 4-Column Compare, Judge & Kling Queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDbForTests();
    resetRateLimiterForTests();
    resetMockMediaTasksForTests();
    process.env.SUPABASE_MOCK_MODE = 'true';
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.MISTRAL_API_KEY;
    delete process.env.COHERE_API_KEY;
    mockAuth.mockResolvedValue({ userId: 'user-sprint2-test' });
  });

  it('honors routing policies (fastest, cheapest, privacy_first, best_quality)', () => {
    const fast = selectModelForIntent({
      intent: 'deep_coding',
      routingPolicy: 'fastest',
    });
    expect(fast.modelId).toBe('gemini-3.5-flash');

    const cheap = selectModelForIntent({
      intent: 'deep_coding',
      routingPolicy: 'cheapest',
    });
    expect(cheap.modelId).toBe('nvidia/nemotron-3.5-lightning:free');

    const crossProviderCoding = selectModelForIntent({
      intent: 'deep_coding',
      availableProviders: new Set(['gemini', 'groq', 'cohere', 'openrouter']),
    });
    expect(crossProviderCoding.modelId).toBe('openai/gpt-oss-120b');

    const crossProviderResearch = selectModelForIntent({
      intent: 'research_proof',
      availableProviders: new Set(['gemini', 'groq', 'cohere', 'openrouter']),
    });
    expect(crossProviderResearch.modelId).toBe('command-a-reasoning-08-2025');

    const privacyLocal = selectSmartRouteModel({
      promptText: 'Summarize medical notes safely',
      routingPolicy: 'privacy_first',
      customModels: [
        {
          id: 'custom:ollama-llama4',
          providerId: 'prov-1',
          providerName: 'Ollama',
          baseUrl: 'http://localhost:11434/v1',
          modelSlug: 'llama4',
          displayName: 'Ollama Llama 4',
          contextWindow: 128_000,
          supportsVision: false,
          isEnabled: true,
          hasApiKey: false,
        },
      ],
    });
    expect(privacyLocal.modelId).toBe('custom:ollama-llama4');
  });

  it('streams up to 4 compare columns with per-column latencyMs and supports Judge scoring', async () => {
    const fourModels = [
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'claude-sonnet-5-5',
      'gpt-6.2-sol',
    ];
    const compareRes = await comparePost(
      new Request('http://localhost:3000/api/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: 'thread-4col-1',
          models: fourModels,
          messages: [{ role: 'user', content: 'Design a rate limiter in TypeScript' }],
        }),
      })
    );

    expect(compareRes.status).toBe(200);
    const events = await readCompareEvents(compareRes);
    const doneEvents = events.filter((e) => e.type === 'column-done');
    expect(doneEvents).toHaveLength(4);
    for (const doneEvt of doneEvents) {
      expect(typeof doneEvt.latencyMs).toBe('number');
    }

    const judgeRes = await comparePost(
      new Request('http://localhost:3000/api/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: 'thread-4col-1',
          judge: true,
          demoPreviewMode: true,
          judgeCriteria: 'Code clarity and edge-case coverage',
          columnResponses: [
            {
              modelId: 'gemini-4-neon',
              content:
                '```ts\nexport function allow() { return true; }\n```\n\n- Handles burst\n- O(1) memory',
            },
            {
              modelId: 'claude-sonnet-5-5',
              content: 'Short basic answer.',
            },
          ],
        }),
      })
    );
    expect(judgeRes.status).toBe(200);
    const judgeJson = (await judgeRes.json()) as {
      ok: boolean;
      judgeResult: { winnerModelId: string; scores: Array<{ score: number }> };
    };
    expect(judgeJson.ok).toBe(true);
    expect(judgeJson.judgeResult.winnerModelId).toBe('gemini-4-neon');
    expect(judgeJson.judgeResult.scores).toHaveLength(2);
  });

  it('tracks multi-output generation params, progress/ETA, and cancellation in Kling mock queue', async () => {
    const task = await startKlingGeneration({
      prompt: 'Architectural sunlit studio',
      mediaType: 'image',
      aspectRatio: '21:9',
      modelVersion: 'kling-v2-master',
      count: 3,
      negativePrompt: 'blurry, lowres',
      seed: 42,
      stylePreset: 'cinematic',
      resolution: '4k',
    });

    expect(task.count).toBe(3);
    expect(task.modelVersion).toBe('kling-v2-master');

    const p1 = await pollKlingTaskStatus({
      taskId: task.taskId,
      mediaType: 'image',
    });
    expect(p1.status).toBe('processing');
    expect(p1.progress).toBeGreaterThan(20);

    const p2 = await pollKlingTaskStatus({
      taskId: task.taskId,
      mediaType: 'image',
    });
    expect(p2.status).toBe('succeed');
    expect(p2.mediaUrls).toHaveLength(3);

    const task2 = await startKlingGeneration({
      prompt: 'Cancelable clip',
      mediaType: 'video',
      duration: '10',
      cameraMotion: 'orbit',
    });
    const cancelled = cancelMockMediaTask(task2.taskId);
    expect(cancelled?.status).toBe('cancelled');
  });
});
