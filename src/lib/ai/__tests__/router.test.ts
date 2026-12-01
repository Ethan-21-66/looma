import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
      requestedModelId: 'gemini-2.5-pro',
      messages: [{ role: 'user', content: 'Explain Looma fallback' }],
    });

    expect(result.keySource).toBe('mock');
    expect(result.fallbackUsed).toBe(false);
    expect(result.modelId).toBe('gemini-2.5-pro');

    let output = '';
    for await (const chunk of result.textStream) {
      output += chunk;
    }
    expect(output).toContain('Gemini 2.5 Pro');
    expect(output).toContain('Explain Looma fallback');
  });

  it('automatically falls back when primary model fails before first token', async () => {
    process.env.GEMINI_API_KEY = 'AIzaLiveGeminiKey12345';
    process.env.ANTHROPIC_API_KEY = 'sk-ant-live-key-12345';

    const mockFactory: StreamFactory = ({ modelDef }) => {
      if (modelDef.id === 'gemini-2.5-pro' || modelDef.id === 'gemini-2.5-flash') {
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
      requestedModelId: 'gemini-2.5-pro',
      messages: [{ role: 'user', content: 'Hello' }],
      streamFactory: mockFactory,
    });

    expect(result.fallbackUsed).toBe(true);
    expect(result.requestedModelId).toBe('gemini-2.5-pro');
    expect(result.modelId).toBe('claude-sonnet-4');
    expect(result.fallbackReason).toContain('429 Too Many Requests');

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
        requestedModelId: 'gemini-2.5-pro',
        messages: [{ role: 'user', content: 'Hello' }],
        streamFactory: failingFactory,
      })
    ).rejects.toThrow(/All configured AI providers failed/i);
  });

  it('triggers multi-tier fallback to gemini-2.5-flash when primary emits empty stream', async () => {
    process.env.GEMINI_API_KEY = 'AIzaLiveGeminiKey12345';

    const emptyPrimaryFactory: StreamFactory = ({ modelDef }) => {
      if (modelDef.id === 'gemini-2.5-pro') {
        return {
          textStream: {
            async *[Symbol.asyncIterator]() {
              // Emits nothing (simulates AI SDK NoOutputGeneratedError)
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
            yield 'Recovered via Flash';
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
      requestedModelId: 'gemini-2.5-pro',
      messages: [{ role: 'user', content: 'Hello' }],
      streamFactory: emptyPrimaryFactory,
    });

    expect(result.fallbackUsed).toBe(true);
    expect(result.modelId).toBe('gemini-2.5-flash');
    expect(result.fallbackReason).toContain('without emitting');

    let text = '';
    for await (const chunk of result.textStream) {
      text += chunk;
    }
    expect(text).toBe('Recovered via Flash');
  });

  it('supports Auto-Route selection for coding/architecture prompts', async () => {
    const result = await streamWithFallback({
      requestedModelId: 'auto',
      messages: [
        {
          role: 'user',
          content: 'Architect a distributed TypeScript SQL rate limiter',
        },
      ],
    });

    expect(result.autoRouted).toBe(true);
    expect(result.keySource).toBe('mock');
    expect(['claude-sonnet-4', 'gemini-2.5-pro', 'gpt-4o']).toContain(
      result.modelId
    );
  });
});
