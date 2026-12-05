import { createAnthropic } from '@ai-sdk/anthropic';
import { getModelById, isRetiredModelId } from '@/lib/ai/registry';
import { normalizeProviderError } from '@/lib/api/errors';
import type { LiveFetchedModel } from '@/types/ai';
import {
  createAiSdkStreamHandle,
  extractStandardUsage,
  type ProviderAdapter,
  runAiSdkComplete,
  validateAiSdkStreamProbe,
} from './types';

export const ANTHROPIC_API_VERSION = '2026-10-21';

export const anthropicAdapter: ProviderAdapter = {
  provider: 'anthropic',

  async listModels({ apiKey, signal }): Promise<LiveFetchedModel[]> {
    const res = await fetch('https://api.anthropic.com/v1/models', {
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_API_VERSION,
      },
      signal: signal ?? AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`Anthropic models API returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        display_name?: string;
      }>;
    };

    const models: LiveFetchedModel[] = [];
    for (const item of json.data ?? []) {
      const id = item.id ?? '';
      if (!id || isRetiredModelId(id)) continue;
      models.push({
        id,
        name: item.display_name || id,
        provider: 'anthropic',
        contextWindow: id.includes('fable') ? 500_000 : 200_000,
      });
    }
    return models;
  },

  async validateKey({ apiKey, modelSlug, signal }) {
    const slug = modelSlug || 'claude-haiku-5-5';
    const def = getModelById(slug);
    const provider = createAnthropic({
      apiKey,
      headers: { 'anthropic-version': ANTHROPIC_API_VERSION },
    });
    return validateAiSdkStreamProbe({
      model: provider(slug),
      provider: 'anthropic',
      label: def?.name ?? slug,
      signal,
    });
  },

  stream(params) {
    const provider = createAnthropic({
      apiKey: params.apiKey,
      headers: { 'anthropic-version': ANTHROPIC_API_VERSION },
    });
    return createAiSdkStreamHandle({
      model: provider(params.modelDef.id),
      streamParams: params,
    });
  },

  complete(params) {
    const provider = createAnthropic({
      apiKey: params.apiKey,
      headers: { 'anthropic-version': ANTHROPIC_API_VERSION },
    });
    return runAiSdkComplete({
      model: provider(params.modelDef.id),
      completeParams: params,
    });
  },

  normalizeError(err: unknown, requestId?: string) {
    return normalizeProviderError(err, { provider: 'anthropic', requestId });
  },

  extractUsage(modelId, raw, fallback) {
    return extractStandardUsage(modelId, raw, fallback);
  },
};
