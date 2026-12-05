import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { normalizeProviderError } from '@/lib/api/errors';
import {
  safeFetchWithSsrfGuard,
  validateProviderBaseUrlStrict,
} from '@/lib/security/url-guard';
import type { LiveFetchedModel } from '@/types/ai';
import {
  createAiSdkStreamHandle,
  extractStandardUsage,
  type ProviderAdapter,
  runAiSdkComplete,
  validateAiSdkStreamProbe,
} from './types';

function createCustomClient(params: {
  name: string;
  baseUrl: string;
  apiKey: string;
}) {
  return createOpenAICompatible({
    name: params.name,
    apiKey: params.apiKey || 'looma-local-key',
    baseURL: params.baseUrl,
    includeUsage: true,
  });
}

export const customAdapter: ProviderAdapter = {
  provider: 'custom',

  async listModels({ apiKey, baseUrl, signal }): Promise<LiveFetchedModel[]> {
    if (!baseUrl) {
      throw new Error('Custom provider base URL is required.');
    }
    const ssrfCheck = await validateProviderBaseUrlStrict(baseUrl);
    if (!ssrfCheck.valid || !ssrfCheck.normalizedUrl) {
      throw new Error(ssrfCheck.error ?? 'Blocked custom provider base URL.');
    }

    const res = await safeFetchWithSsrfGuard(
      `${ssrfCheck.normalizedUrl}/models`,
      {
        method: 'GET',
        headers: {
          ...(apiKey && apiKey !== 'looma-local-key'
            ? { Authorization: `Bearer ${apiKey}` }
            : {}),
        },
        signal,
        timeoutMs: 8000,
        maxResponseBytes: 2 * 1024 * 1024,
      }
    );

    if (!res.ok) {
      throw new Error(`Custom endpoint /models returned HTTP ${res.status}`);
    }

    const json = JSON.parse(res.text) as {
      data?: Array<{ id?: string }>;
    };
    return (json.data ?? [])
      .filter((item) => Boolean(item.id))
      .map((item) => ({
        id: item.id!,
        name: item.id!,
        provider: 'openrouter',
        contextWindow: 128_000,
      }));
  },

  async validateKey({ apiKey, baseUrl, modelSlug, signal }) {
    if (!baseUrl) {
      return {
        ok: false,
        status: 'invalid',
        latencyMs: 0,
        message: 'Custom provider base URL is required.',
      };
    }

    const ssrfCheck = await validateProviderBaseUrlStrict(baseUrl);
    if (!ssrfCheck.valid || !ssrfCheck.normalizedUrl) {
      return {
        ok: false,
        status: 'invalid',
        latencyMs: 0,
        message: ssrfCheck.error ?? 'Blocked custom provider base URL.',
      };
    }

    const client = createCustomClient({
      name: 'custom-test',
      baseUrl: ssrfCheck.normalizedUrl,
      apiKey: apiKey || 'looma-local-key',
    });
    return validateAiSdkStreamProbe({
      model: client.chatModel(modelSlug || 'gpt-6-luna'),
      provider: 'custom',
      label: 'Custom OpenAI-compatible endpoint',
      signal,
    });
  },

  stream(params) {
    if (!params.modelDef.customBaseUrl || !params.modelDef.customModelSlug) {
      throw new Error(
        `Custom model ${params.modelDef.name} is missing a base URL or model slug.`
      );
    }
    const client = createCustomClient({
      name: params.modelDef.customProviderName || 'custom',
      baseUrl: params.modelDef.customBaseUrl,
      apiKey: params.apiKey,
    });
    return createAiSdkStreamHandle({
      model: client.chatModel(params.modelDef.customModelSlug),
      streamParams: params,
    });
  },

  complete(params) {
    if (!params.modelDef.customBaseUrl || !params.modelDef.customModelSlug) {
      throw new Error(
        `Custom model ${params.modelDef.name} is missing a base URL or model slug.`
      );
    }
    const client = createCustomClient({
      name: params.modelDef.customProviderName || 'custom',
      baseUrl: params.modelDef.customBaseUrl,
      apiKey: params.apiKey,
    });
    return runAiSdkComplete({
      model: client.chatModel(params.modelDef.customModelSlug),
      completeParams: params,
    });
  },

  normalizeError(err: unknown, requestId?: string) {
    return normalizeProviderError(err, { provider: 'custom', requestId });
  },

  extractUsage(modelId, raw, fallback) {
    return extractStandardUsage(modelId, raw, fallback);
  },
};
