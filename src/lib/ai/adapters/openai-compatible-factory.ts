import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { getModelById, isRetiredModelId } from '@/lib/ai/registry';
import { normalizeProviderError } from '@/lib/api/errors';
import type { LiveFetchedModel } from '@/types/ai';
import {
  type AdapterStreamParams,
  createAiSdkStreamHandle,
  extractStandardUsage,
  type ProviderAdapter,
  runAiSdkComplete,
  validateAiSdkStreamProbe,
} from './types';

export type OpenAICompatibleProviderId =
  | 'openrouter'
  | 'groq'
  | 'mistral'
  | 'cohere';

export interface OpenAICompatibleConfig {
  provider: OpenAICompatibleProviderId;
  displayName: string;
  baseURL: string;
  defaultProbeSlug: string;
  defaultContextWindow: number;
  headers?: () => Record<string, string>;
  sanitizeGroq?: boolean;
  filterModel?: (id: string, raw: Record<string, unknown>) => boolean;
  sortModels?: (items: Array<Record<string, unknown>>) => Array<Record<string, unknown>>;
  limitModels?: number;
}

export const OPENAI_COMPATIBLE_BASE_URLS: Record<
  OpenAICompatibleProviderId,
  string
> = {
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
  mistral: 'https://api.mistral.ai/v1',
  cohere: 'https://api.cohere.ai/compatibility/v1',
};

/** Clamps zero/non-positive temperatures for Groq compatibility. */
export function clampGroqTemperature(
  temperature?: number
): number | undefined {
  if (typeof temperature !== 'number') return undefined;
  return temperature <= 0 ? 0.01 : temperature;
}

/**
 * Strips unsupported fields (`logprobs`, `logit_bias`, `top_logprobs`,
 * `messages[].name`) and clamps zero temperatures before Groq requests.
 */
export function sanitizeGroqRequestPayload(
  payload: Record<string, unknown>
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = { ...payload };
  delete cleaned.logprobs;
  delete cleaned.logit_bias;
  delete cleaned.top_logprobs;

  if (typeof cleaned.temperature === 'number' && cleaned.temperature <= 0) {
    cleaned.temperature = 0.01;
  }

  if (Array.isArray(cleaned.messages)) {
    cleaned.messages = cleaned.messages.map((msg) => {
      if (!msg || typeof msg !== 'object') return msg;
      const rest = { ...(msg as Record<string, unknown>) };
      delete rest.name;
      return rest;
    });
  }

  return cleaned;
}

export function createGroqSanitizingFetch(): typeof fetch {
  return (async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
  ) => {
    if (typeof init?.body === 'string') {
      try {
        const parsed = JSON.parse(init.body) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const sanitized = sanitizeGroqRequestPayload(parsed);
          return fetch(input, {
            ...init,
            body: JSON.stringify(sanitized),
          });
        }
      } catch {
        // Non-JSON payload; pass through untouched
      }
    }
    return fetch(input, init);
  }) as typeof fetch;
}

const PROVIDER_CONFIGS: Record<
  OpenAICompatibleProviderId,
  OpenAICompatibleConfig
> = {
  openrouter: {
    provider: 'openrouter',
    displayName: 'OpenRouter',
    baseURL: OPENAI_COMPATIBLE_BASE_URLS.openrouter,
    defaultProbeSlug: 'nvidia/nemotron-3.5-lightning:free',
    defaultContextWindow: 128_000,
    headers: () => ({
      'HTTP-Referer':
        process.env.NEXT_PUBLIC_APP_URL?.trim() || 'https://looma.app',
      'X-Title': 'Looma Workspace',
    }),
    limitModels: 60,
    sortModels: (items) =>
      [...items].sort((a, b) => {
        const aId = String(a.id ?? '');
        const bId = String(b.id ?? '');
        const aFree = aId === 'openrouter/free' || aId.endsWith(':free') ? 0 : 1;
        const bFree = bId === 'openrouter/free' || bId.endsWith(':free') ? 0 : 1;
        return aFree - bFree;
      }),
  },
  groq: {
    provider: 'groq',
    displayName: 'Groq',
    baseURL: OPENAI_COMPATIBLE_BASE_URLS.groq,
    defaultProbeSlug: 'openai/gpt-oss-20b',
    defaultContextWindow: 131_072,
    sanitizeGroq: true,
    filterModel: (id, raw) => {
      if (raw.active === false) return false;
      return !/whisper|orpheus|prompt-guard|safeguard|tts|guard/i.test(id);
    },
  },
  mistral: {
    provider: 'mistral',
    displayName: 'Mistral',
    baseURL: OPENAI_COMPATIBLE_BASE_URLS.mistral,
    defaultProbeSlug: 'mistral-small-latest',
    defaultContextWindow: 128_000,
    filterModel: (id) =>
      !/embed|moderation|ocr|voxtral|transcribe|tts|-fim/i.test(id),
  },
  cohere: {
    provider: 'cohere',
    displayName: 'Cohere',
    baseURL: OPENAI_COMPATIBLE_BASE_URLS.cohere,
    defaultProbeSlug: 'command-a-03-2025',
    defaultContextWindow: 128_000,
    filterModel: (id) => !/embed|rerank|parse|transcribe/i.test(id),
  },
};

export function createOpenAICompatibleProviderClient(
  provider: OpenAICompatibleProviderId,
  apiKey: string
) {
  const cfg = PROVIDER_CONFIGS[provider];
  return createOpenAICompatible({
    name: cfg.provider,
    apiKey,
    baseURL: cfg.baseURL,
    headers: cfg.headers?.(),
    includeUsage: true,
    ...(cfg.sanitizeGroq ? { fetch: createGroqSanitizingFetch() } : {}),
  });
}

function normalizeStreamParams(
  provider: OpenAICompatibleProviderId,
  params: AdapterStreamParams
): AdapterStreamParams {
  if (provider !== 'groq') return params;
  return {
    ...params,
    temperature: clampGroqTemperature(params.temperature),
  };
}

export function createOpenAICompatibleAdapter(
  provider: OpenAICompatibleProviderId
): ProviderAdapter {
  const cfg = PROVIDER_CONFIGS[provider];

  return {
    provider,

    async listModels({ apiKey, signal }): Promise<LiveFetchedModel[]> {
      const res = await fetch(`${cfg.baseURL}/models`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(cfg.headers?.() ?? {}),
        },
        signal: signal ?? AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        throw new Error(`${cfg.displayName} models API returned HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        data?: Array<Record<string, unknown>>;
      };

      const rawItems = cfg.sortModels
        ? cfg.sortModels(json.data ?? [])
        : (json.data ?? []);
      const limited = cfg.limitModels
        ? rawItems.slice(0, cfg.limitModels)
        : rawItems;

      const models: LiveFetchedModel[] = [];
      for (const item of limited) {
        const id = typeof item.id === 'string' ? item.id : '';
        if (!id || isRetiredModelId(id)) continue;
        if (cfg.filterModel && !cfg.filterModel(id, item)) continue;
        const ctxRaw =
          typeof item.context_window === 'number'
            ? item.context_window
            : typeof item.context_length === 'number'
              ? item.context_length
              : cfg.defaultContextWindow;
        models.push({
          id,
          name: typeof item.name === 'string' && item.name ? item.name : id,
          provider,
          contextWindow: ctxRaw,
        });
      }
      return models;
    },

    async validateKey({ apiKey, modelSlug, signal }) {
      const slug = modelSlug || cfg.defaultProbeSlug;
      const def = getModelById(slug);
      const client = createOpenAICompatibleProviderClient(provider, apiKey);
      return validateAiSdkStreamProbe({
        model: client.chatModel(slug),
        provider,
        label: def?.name ?? slug,
        signal,
      });
    },

    stream(params) {
      const client = createOpenAICompatibleProviderClient(
        provider,
        params.apiKey
      );
      return createAiSdkStreamHandle({
        model: client.chatModel(params.modelDef.id),
        streamParams: normalizeStreamParams(provider, params),
      });
    },

    complete(params) {
      const client = createOpenAICompatibleProviderClient(
        provider,
        params.apiKey
      );
      return runAiSdkComplete({
        model: client.chatModel(params.modelDef.id),
        completeParams: normalizeStreamParams(provider, params),
      });
    },

    normalizeError(err: unknown, requestId?: string) {
      return normalizeProviderError(err, { provider, requestId });
    },

    extractUsage(modelId, raw, fallback) {
      return extractStandardUsage(modelId, raw, fallback);
    },
  };
}
