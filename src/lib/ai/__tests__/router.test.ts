import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@google/genai', () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      generateContent: async () => {
        throw new Error('400 API key not valid (test offline)');
      },
    };
  },
}));
import {
  resetMockDbForTests,
  setMockUserApiKeyForTests,
} from '@/lib/db/queries';
import {
  resolveProviderApiKey,
  streamWithFallback,
  type StreamFactory,
} from '../router';

describe('AI Router & Automatic Fallback', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    resetMockDbForTests();
    process.env = { ...originalEnv };
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.MISTRAL_API_KEY;
    delete process.env.COHERE_API_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('prefers decrypted user BYOK key over platform env key', async () => {
    process.env.GEMINI_API_KEY = 'AIzaEnvFallbackKey12345';
    setMockUserApiKeyForTests('user-1', 'gemini', 'AIzaUserByokKey99999');

    const resolved = await resolveProviderApiKey('gemini', 'user-1');
    expect(resolved).toEqual({
      apiKey: 'AIzaUserByokKey99999',
      source: 'byok',
    });
  });

  it('ignores placeholder keys and returns clean mock stream when no live keys exist', async () => {
    process.env.GEMINI_API_KEY = 'AIza...';
    process.env.OPENROUTER_API_KEY = 'sk-or-...';

    const result = await streamWithFallback({
      requestedModelId: 'gemini-4-hydrogen',
      messages: [{ role: 'user', content: 'Explain Looma fallback' }],
    });

    expect(result.keySource).toBe('mock');
    expect(result.fallbackUsed).toBe(false);
    expect(result.modelId).toBe('gemini-4-hydrogen');

    let output = '';
    for await (const chunk of result.textStream) {
      output += chunk;
    }
    expect(output).toContain('Gemini 4 Hydrogen');
    expect(output).toContain('Explain Looma fallback');
  });

  it('automatically falls back across active Gemini models when primary fails', async () => {
    process.env.GEMINI_API_KEY = 'AIzaLiveGeminiKey12345';

    const mockFactory: StreamFactory = ({ modelDef }) => {
      if (modelDef.id === 'gemini-4-hydrogen') {
        return {
          textStream: {
            async *[Symbol.asyncIterator]() {
              throw new Error('429 Too Many Requests');
            },
          },
          getUsage: async () => ({
            promptTokens: 0,
            completionTokens: 0,
            estimatedCostUsd: 0,
          }),
        };
      }

      return {
        textStream: {
          async *[Symbol.asyncIterator]() {
            yield 'Fallback ';
            yield 'succeeded.';
          },
        },
        getUsage: async () => ({
          promptTokens: 15,
          completionTokens: 5,
          estimatedCostUsd: 0.00012,
        }),
      };
    };

    const result = await streamWithFallback({
      requestedModelId: 'gemini-4-hydrogen',
      messages: [{ role: 'user', content: 'Hello' }],
      streamFactory: mockFactory,
    });

    expect(result.fallbackUsed).toBe(true);
    expect(result.requestedModelId).toBe('gemini-4-hydrogen');
    expect(result.modelId).toBe('gemini-3.5-flash');
    expect(result.fallbackReason).toMatch(/rate limited/i);
    expect(result.rawFallbackError).toContain('429 Too Many Requests');

    let fullText = '';
    for await (const delta of result.textStream) {
      fullText += delta;
    }
    expect(fullText).toBe('Fallback succeeded.');
  });

  it('throws when every configured live provider fails', async () => {
    process.env.GEMINI_API_KEY = 'AIzaLiveGeminiKey12345';

    const failingFactory: StreamFactory = () => ({
      textStream: {
        async *[Symbol.asyncIterator]() {
          throw new Error('503 Service Unavailable');
        },
      },
      getUsage: async () => ({
        promptTokens: 0,
        completionTokens: 0,
        estimatedCostUsd: 0,
      }),
    });

    await expect(
      streamWithFallback({
        requestedModelId: 'gemini-4-hydrogen',
        messages: [{ role: 'user', content: 'Hello' }],
        streamFactory: failingFactory,
      })
    ).rejects.toThrow(/All configured AI providers failed/i);
  });

  it('triggers multi-tier fallback to gemini-3.5-flash when primary emits empty stream', async () => {
    process.env.GEMINI_API_KEY = 'AIzaLiveGeminiKey12345';

    const emptyPrimaryFactory: StreamFactory = ({ modelDef }) => {
      if (modelDef.id === 'gemini-4-hydrogen') {
        return {
          textStream: {
            async *[Symbol.asyncIterator]() {
              // Emits nothing
            },
          },
          getUsage: async () => ({
            promptTokens: 0,
            completionTokens: 0,
            estimatedCostUsd: 0,
          }),
        };
      }

      return {
        textStream: {
          async *[Symbol.asyncIterator]() {
            yield 'Recovered via 3.5 Flash';
          },
        },
        getUsage: async () => ({
          promptTokens: 10,
          completionTokens: 4,
          estimatedCostUsd: 0.00001,
        }),
      };
    };

    const result = await streamWithFallback({
      requestedModelId: 'gemini-4-hydrogen',
      messages: [{ role: 'user', content: 'Hello' }],
      streamFactory: emptyPrimaryFactory,
    });

    expect(result.fallbackUsed).toBe(true);
    expect(result.modelId).toBe('gemini-3.5-flash');
    expect(result.fallbackReason).toMatch(/unavailable/i);
    expect(result.rawFallbackError).toContain('without emitting');

    let text = '';
    for await (const chunk of result.textStream) {
      text += chunk;
    }
    expect(text).toBe('Recovered via 3.5 Flash');
  });

  it('remaps retired or unknown model IDs and surfaces clear fallback reason', async () => {
    const retired = await streamWithFallback({
      requestedModelId: 'gemini-2.5-pro',
      messages: [{ role: 'user', content: 'Test retired fallback' }],
    });

    expect(retired.fallbackUsed).toBe(true);
    expect(retired.modelId).toBe('gemini-4-hydrogen');
    expect(retired.fallbackReason).toContain('retired');

    const unknown = await streamWithFallback({
      requestedModelId: 'nonexistent-model-xyz',
      messages: [{ role: 'user', content: 'Test missing model' }],
    });

    expect(unknown.fallbackUsed).toBe(true);
    expect(unknown.modelId).toBe('gemini-4-hydrogen');
    expect(unknown.fallbackReason).toContain('not available');
  });

  it('never sends literal auto/auto-route to providers and resolves smart concrete models', async () => {
    process.env.GEMINI_API_KEY = 'AIzaLiveGeminiKey12345';
    const seenIds: string[] = [];

    const spyFactory: StreamFactory = ({ modelDef }) => {
      seenIds.push(modelDef.id);
      return {
        textStream: {
          async *[Symbol.asyncIterator]() {
            yield 'Routed OK';
          },
        },
        getUsage: async () => ({
          promptTokens: 10,
          completionTokens: 2,
          estimatedCostUsd: 0.00001,
        }),
      };
    };

    const complex = await streamWithFallback({
      requestedModelId: 'auto',
      messages: [
        {
          role: 'user',
          content: 'Architect a distributed TypeScript SQL rate limiter',
        },
      ],
      streamFactory: spyFactory,
    });
    expect(complex.autoRouted).toBe(true);
    expect(complex.modelId).toBe('gemini-4-hydrogen');
    expect(seenIds[0]).toBe('gemini-4-hydrogen');

    const simple = await streamWithFallback({
      requestedModelId: 'auto-route',
      messages: [{ role: 'user', content: 'Hi there!' }],
      streamFactory: spyFactory,
    });
    expect(simple.autoRouted).toBe(true);
    expect(simple.modelId).toBe('gemini-3.5-flash-lite');
    expect(seenIds).not.toContain('auto');
    expect(seenIds).not.toContain('auto-route');
  });

  it('propagates AbortSignal directly to upstream provider stream and stops iterating', async () => {
    process.env.GEMINI_API_KEY = 'AIzaLiveGeminiKey12345';
    const controller = new AbortController();
    let seenAbortSignal: AbortSignal | undefined;

    const abortableFactory: StreamFactory = ({ abortSignal }) => {
      seenAbortSignal = abortSignal;
      return {
        textStream: {
          async *[Symbol.asyncIterator]() {
            yield 'First';
            controller.abort();
            yield 'ShouldNotEmit';
          },
        },
        getUsage: async () => ({
          promptTokens: 4,
          completionTokens: 1,
          estimatedCostUsd: 0.00001,
        }),
      };
    };

    const res = await streamWithFallback({
      requestedModelId: 'gemini-4-hydrogen',
      messages: [{ role: 'user', content: 'Abort test' }],
      abortSignal: controller.signal,
      streamFactory: abortableFactory,
    });

    expect(seenAbortSignal).toBe(controller.signal);

    const chunks: string[] = [];
    for await (const chunk of res.textStream) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(['First']);
  });

  it('detects long_doc and web_search tasks in selectSmartRouteModel and formats Switched-to fallback notices', async () => {
    const { selectSmartRouteModel } = await import('../registry');
    const longDoc = selectSmartRouteModel({
      promptText: 'Summarize this 5000 char document',
      attachments: [
        {
          name: 'spec.pdf',
          type: 'application/pdf',
          storagePath: 'u/t/spec.pdf',
          size: 400_000,
          kind: 'document',
          chunkCount: 18,
        },
      ],
    });
    expect(longDoc.intent).toBe('long_doc');
    expect(longDoc.modelId).toBe('gemini-4-hydrogen');

    const webSearch = selectSmartRouteModel({
      promptText: 'Latest benchmarks today',
      tavilyEnabled: true,
    });
    expect(webSearch.intent).toBe('web_search');

    process.env.GEMINI_API_KEY = 'AIzaLiveGeminiKey12345';
    const rateLimitFactory: StreamFactory = ({ modelDef }) => {
      if (modelDef.id === 'gemini-4-hydrogen') {
        return {
          textStream: {
            async *[Symbol.asyncIterator]() {
              throw new Error('429 rate limit exceeded');
            },
          },
          getUsage: async () => ({
            promptTokens: 0,
            completionTokens: 0,
            estimatedCostUsd: 0,
          }),
        };
      }
      return {
        textStream: {
          async *[Symbol.asyncIterator]() {
            yield 'Switched cleanly';
          },
        },
        getUsage: async () => ({
          promptTokens: 5,
          completionTokens: 2,
          estimatedCostUsd: 0.00001,
        }),
      };
    };

    const res = await streamWithFallback({
      requestedModelId: 'gemini-4-hydrogen',
      messages: [{ role: 'user', content: 'Hello' }],
      streamFactory: rateLimitFactory,
    });
    expect(res.fallbackUsed).toBe(true);
    expect(res.fallbackReason).toMatch(/Switched to Gemini 3\.5 Flash/i);
  });

  it('fails over on 402 billing exhaustion and pre-first-token timeout before emitting stream deltas', async () => {
    process.env.GROQ_API_KEY = 'gsk_test_groq_key_12345';
    process.env.GEMINI_API_KEY = 'AIzaLiveGeminiKey12345';

    const visited: string[] = [];
    const mixedFailureFactory: StreamFactory = ({ modelDef, abortSignal }) => {
      visited.push(modelDef.id);
      if (modelDef.id === 'openai/gpt-oss-120b') {
        return {
          textStream: {
            async *[Symbol.asyncIterator]() {
              throw Object.assign(new Error('402 credit balance is too low'), {
                status: 402,
              });
            },
          },
          getUsage: async () => ({ promptTokens: 0, completionTokens: 0, estimatedCostUsd: 0 }),
        };
      }
      if (modelDef.id === 'gemini-4-hydrogen') {
        return {
          textStream: {
            async *[Symbol.asyncIterator]() {
              await new Promise((_resolve, reject) => {
                abortSignal?.addEventListener(
                  'abort',
                  () => reject(abortSignal.reason ?? new DOMException('Timeout', 'TimeoutError')),
                  { once: true }
                );
              });
              yield 'Never reached';
            },
          },
          getUsage: async () => ({ promptTokens: 0, completionTokens: 0, estimatedCostUsd: 0 }),
        };
      }
      return {
        textStream: {
          async *[Symbol.asyncIterator]() {
            yield 'Cohere recovered';
          },
        },
        getUsage: async () => ({ promptTokens: 8, completionTokens: 3, estimatedCostUsd: 0.0001 }),
      };
    };

    process.env.COHERE_API_KEY = 'cohere_test_key_12345';
    const result = await streamWithFallback({
      requestedModelId: 'openai/gpt-oss-120b',
      messages: [{ role: 'user', content: 'Recover cleanly' }],
      firstTokenTimeoutMs: 40,
      streamFactory: mixedFailureFactory,
    });

    expect(visited).toEqual(['openai/gpt-oss-120b', 'gemini-4-hydrogen', 'command-a-03-2025']);
    expect(result.fallbackUsed).toBe(true);
    expect(result.modelId).toBe('command-a-03-2025');
    expect(result.fallbackReason).toMatch(/quota exhausted/i);
    expect(result.rawFallbackError).toContain('HTTP 402');
    expect(result.rawFallbackError).toContain('pre-first-token timeout');

    let text = '';
    for await (const delta of result.textStream) {
      text += delta;
    }
    expect(text).toBe('Cohere recovered');
  });

  it('strips tools on OpenRouter :free endpoints and reroutes when requireTools is set', async () => {
    process.env.OPENROUTER_API_KEY = 'sk-or-test-key-12345';
    process.env.GROQ_API_KEY = 'gsk_test_groq_key_12345';

    const dummyTools = {
      webLookup: { description: 'Lookup data' },
    } as unknown as Parameters<StreamFactory>[0]['tools'];

    const capturedToolsByModel: Array<{ id: string; hasTools: boolean }> = [];
    const probeFactory: StreamFactory = ({ modelDef, tools }) => {
      capturedToolsByModel.push({ id: modelDef.id, hasTools: Boolean(tools) });
      return {
        textStream: {
          async *[Symbol.asyncIterator]() {
            yield 'ok';
          },
        },
        getUsage: async () => ({ promptTokens: 5, completionTokens: 1, estimatedCostUsd: 0 }),
      };
    };

    // Optional tools: strips tools on openrouter/free rather than failing with upstream 400/404
    const stripped = await streamWithFallback({
      requestedModelId: 'openrouter/free',
      messages: [{ role: 'user', content: 'Hi' }],
      tools: dummyTools,
      streamFactory: probeFactory,
    });
    expect(stripped.modelId).toBe('openrouter/free');
    expect(capturedToolsByModel[0]).toEqual({ id: 'openrouter/free', hasTools: false });

    // Strict requireTools: automatically reroutes off openrouter/free to tool-capable fallback
    const rerouted = await streamWithFallback({
      requestedModelId: 'openrouter/free',
      messages: [{ role: 'user', content: 'Call a tool' }],
      tools: dummyTools,
      requireTools: true,
      streamFactory: probeFactory,
    });
    expect(rerouted.fallbackUsed).toBe(true);
    expect(rerouted.modelId).toBe('openai/gpt-oss-20b');
    expect(rerouted.fallbackReason).toContain('does not support tool calling');
    expect(capturedToolsByModel[1]).toEqual({ id: 'openai/gpt-oss-20b', hasTools: true });
  });
});
