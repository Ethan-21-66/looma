import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearMockRoutingLogsForTests,
  getMockRoutingLogsForTests,
} from '@/lib/telemetry/tracer';
import {
  listArenaEvals,
  recordUsageLedgerEntry,
  resetMockDbForTests,
  setMockUserApiKeyForTests,
} from '@/lib/db/queries';
import { resetRateLimiterForTests } from '@/lib/security/rate-limit';

const mockAuth = vi.fn();
const mockGenerateText = vi.fn();
const mockStreamText = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

vi.mock('ai', async () => {
  const actual = await vi.importActual<typeof import('ai')>('ai');
  return {
    ...actual,
    generateText: (...args: Parameters<typeof actual.generateText>) =>
      mockGenerateText(...args),
    streamText: (...args: Parameters<typeof actual.streamText>) =>
      mockStreamText(...args),
  };
});

import {
  classifyPromptWithOrchestrator,
  ORCHESTRATOR_ROUTING_TIMEOUT_MS,
} from '@/lib/ai/orchestrator';
import { POST as chatPost } from '@/app/api/chat/route';
import { POST as comparePost } from '@/app/api/compare/route';
import { POST as enhancePost } from '@/app/api/enhance/route';
import {
  DELETE as deleteProfile,
  GET as getProfile,
  PATCH as patchProfile,
} from '@/app/api/profile/route';
import { POST as searchPost } from '@/app/api/search/route';

describe('Phase 3: Orchestrator, Honest Failures, Budget Caps & Privacy Persistence', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDbForTests();
    resetRateLimiterForTests();
    clearMockRoutingLogsForTests();
    process.env = { ...originalEnv, SUPABASE_MOCK_MODE: 'true' };
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.MISTRAL_API_KEY;
    delete process.env.COHERE_API_KEY;
    delete process.env.TAVILY_API_KEY;
    mockAuth.mockResolvedValue({ userId: 'user-phase3-test' });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('uses a 2500ms orchestrator timeout, retries once on transient LLM failure, and tags source as llm or heuristic', async () => {
    expect(ORCHESTRATOR_ROUTING_TIMEOUT_MS).toBe(2500);

    setMockUserApiKeyForTests(
      'user-phase3-test',
      'openai',
      'sk-live-openai-test-key-9999'
    );

    mockGenerateText
      .mockRejectedValueOnce(new Error('Transient 503'))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          intent: 'deep_coding',
          reason: 'TypeScript concurrency debugging',
        }),
      });

    const llmResult = await classifyPromptWithOrchestrator({
      promptText: 'Debug async mutex deadlock in TypeScript',
      orchestratorModelId: 'gpt-6-luna',
      userId: 'user-phase3-test',
      availableProviders: new Set(['openai', 'anthropic']),
    });

    expect(mockGenerateText).toHaveBeenCalledTimes(2);
    expect(
      mockGenerateText.mock.calls.every(
        ([call]) => (call as { maxRetries?: number }).maxRetries === 0
      )
    ).toBe(true);
    expect(llmResult.source).toBe('llm');
    expect(llmResult.liveLlmUsed).toBe(true);
    expect(llmResult.intent).toBe('deep_coding');

    const heuristicResult = await classifyPromptWithOrchestrator({
      promptText: 'Debug async mutex deadlock in TypeScript',
      orchestratorModelId: 'gpt-6-luna',
      availableProviders: new Set(),
    });
    expect(heuristicResult.source).toBe('heuristic');
    expect(heuristicResult.liveLlmUsed).toBe(false);
  });

  it('fails honestly on POST /api/enhance and POST /api/search when unkeyed without demoPreviewMode', async () => {
    const enhanceRes = await enhancePost(
      new Request('http://localhost:3000/api/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Summarize ACID vs BASE' }),
      })
    );
    expect(enhanceRes.status).toBe(400);
    const enhanceJson = (await enhanceRes.json()) as {
      code: string;
      message: string;
    };
    expect(enhanceJson.code).toBe('KEY_MISSING');

    const searchRes = await searchPost(
      new Request('http://localhost:3000/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'Next.js 16 after() API' }),
      })
    );
    expect(searchRes.status).toBe(400);
    const searchJson = (await searchRes.json()) as {
      code: string;
      message: string;
    };
    expect(searchJson.code).toBe('KEY_MISSING');
  });

  it('emits an error web_search tool_call and zero fake citations in /api/chat when Tavily is unkeyed', async () => {
    setMockUserApiKeyForTests(
      'user-phase3-test',
      'openai',
      'sk-live-openai-test-key-1234'
    );
    mockStreamText.mockReturnValueOnce({
      textStream: (async function* () {
        yield 'Live reply without fake web search';
      })(),
      usage: Promise.resolve({ inputTokens: 10, outputTokens: 5 }),
    });

    const honestRes = await chatPost(
      new Request('http://localhost:3000/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: 'gpt-6-nova',
          tavilyEnabled: true,
          demoPreviewMode: false,
          messages: [{ role: 'user', content: 'Latest React release?' }],
        }),
      })
    );
    expect(honestRes.status).toBe(200);
    const rawText = await honestRes.text();
    const events = rawText
      .split('\n\n')
      .filter((f) => f.startsWith('data: '))
      .map((f) => JSON.parse(f.slice(6)));
    const errTool = events.find(
      (e) => e.type === 'tool_call' && e.toolCall?.kind === 'web_search'
    );
    const citationEvt = events.find((e) => e.type === 'citations');
    expect(errTool?.toolCall?.status).toBe('error');
    expect(citationEvt).toBeUndefined();
  });

  it('rejects keyless Judge mode when demoPreviewMode is false, and persists live Judge evals to arena_evals', async () => {
    const keylessJudge = await comparePost(
      new Request('http://localhost:3000/api/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          judge: true,
          demoPreviewMode: false,
          columnResponses: [
            { modelId: 'gemini-4-carbon', content: 'Option A' },
            { modelId: 'claude-sonnet-5-5', content: 'Option B' },
          ],
        }),
      })
    );
    expect(keylessJudge.status).toBe(400);
    const keylessJson = (await keylessJudge.json()) as { code: string };
    expect(keylessJudge.status).toBe(400);
    expect(keylessJson.code).toBe('KEY_MISSING');

    setMockUserApiKeyForTests(
      'user-phase3-test',
      'openai',
      'sk-live-openai-test-key-9999'
    );
    mockGenerateText.mockResolvedValueOnce({
      text: JSON.stringify({
        winnerModelId: 'claude-sonnet-5-5',
        summary: 'More complete error handling.',
        scores: [
          { modelId: 'gemini-4-carbon', score: 7.4, reasoning: 'Concise' },
          { modelId: 'claude-sonnet-5-5', score: 9.1, reasoning: 'Thorough' },
        ],
      }),
    });

    const liveJudge = await comparePost(
      new Request('http://localhost:3000/api/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          compareGroupId: 'grp-live-judge-1',
          judge: true,
          orchestratorModelId: 'gpt-6-luna',
          columnResponses: [
            { modelId: 'gemini-4-carbon', content: 'Option A' },
            { modelId: 'claude-sonnet-5-5', content: 'Option B' },
          ],
        }),
      })
    );
    expect(liveJudge.status).toBe(200);
    const liveJson = (await liveJudge.json()) as {
      ok: boolean;
      persistedEval?: boolean;
      judgeResult: { winnerModelId: string };
    };
    expect(liveJson.persistedEval).toBe(true);
    expect(liveJson.judgeResult.winnerModelId).toBe('claude-sonnet-5-5');

    await new Promise((r) => setTimeout(r, 20));
    const evals = await listArenaEvals('user-phase3-test');
    expect(evals.some((e) => e.compare_group_id === 'grp-live-judge-1')).toBe(
      true
    );
  });

  it('persists privacyMode, routingPolicy, budget caps via /api/profile, enforces 429 QUOTA_EXCEEDED, and clears data on DELETE', async () => {
    const patchRes = await patchProfile(
      new Request('http://localhost:3000/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          privacyMode: true,
          routingPolicy: 'cheapest',
          dailyBudgetCapUsd: 0.5,
          budgetCapUsd: 5.0,
        }),
      })
    );
    expect(patchRes.status).toBe(200);

    const getRes = await getProfile(
      new Request('http://localhost:3000/api/profile')
    );
    const prefs = (await getRes.json()) as {
      privacyMode: boolean;
      routingPolicy: string;
      dailyBudgetCapUsd: number | null;
      budgetCapUsd: number | null;
    };
    expect(prefs.privacyMode).toBe(true);
    expect(prefs.routingPolicy).toBe('cheapest');
    expect(prefs.dailyBudgetCapUsd).toBe(0.5);
    expect(prefs.budgetCapUsd).toBe(5.0);

    await recordUsageLedgerEntry({
      userId: 'user-phase3-test',
      provider: 'openai',
      modelId: 'gpt-6-nova',
      inputTokens: 1000,
      outputTokens: 500,
      costUsd: 0.65,
    });

    const blockedChat = await chatPost(
      new Request('http://localhost:3000/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: 'gemini-4-carbon',
          messages: [
            { role: 'user', content: 'Should be blocked by budget cap' },
          ],
        }),
      })
    );
    expect(blockedChat.status).toBe(429);
    const chatErr = (await blockedChat.json()) as {
      code: string;
      message: string;
    };
    expect(chatErr.code).toBe('QUOTA_EXCEEDED');
    expect(chatErr.message).toContain('Daily budget cap');

    const blockedCompare = await comparePost(
      new Request('http://localhost:3000/api/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          models: ['gemini-4-carbon', 'claude-sonnet-5-5'],
          messages: [{ role: 'user', content: 'Should also be blocked' }],
        }),
      })
    );
    expect(blockedCompare.status).toBe(429);
    const compareErr = (await blockedCompare.json()) as { code: string };
    expect(compareErr.code).toBe('QUOTA_EXCEEDED');

    await patchProfile(
      new Request('http://localhost:3000/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dailyBudgetCapUsd: 10, privacyMode: true }),
      })
    );

    const okChat = await chatPost(
      new Request('http://localhost:3000/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: 'gemini-4-carbon',
          demoPreviewMode: true,
          messages: [{ role: 'user', content: 'Under budget now' }],
        }),
      })
    );
    expect(okChat.status).toBe(200);
    await okChat.text();
    await new Promise((r) => setTimeout(r, 20));
    const traces = getMockRoutingLogsForTests();
    expect(traces.length).toBeGreaterThan(0);
    expect(traces[traces.length - 1].privacyMode).toBe(true);

    const delRes = await deleteProfile(
      new Request('http://localhost:3000/api/profile', { method: 'DELETE' })
    );
    expect(delRes.status).toBe(200);
  });
});
