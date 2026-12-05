import { createOpenAI } from '@ai-sdk/openai';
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

function isChatOpenAiSlug(id: string): boolean {
  if (!id || isRetiredModelId(id)) return false;
  if (
    /embedding|tts|whisper|dall-e|moderation|realtime|transcribe|audio|search|image/i.test(
      id
    )
  ) {
    return false;
  }
  return /^(gpt-|o1|o3|o4|chatgpt-)/i.test(id);
}

export const openaiAdapter: ProviderAdapter = {
  provider: 'openai',

  async listModels({ apiKey, signal }): Promise<LiveFetchedModel[]> {
    const res = await fetch('https://api.openai.com/v1/models', {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: signal ?? AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`OpenAI models API returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      data?: Array<{ id?: string }>;
    };

    const models: LiveFetchedModel[] = [];
    for (const item of json.data ?? []) {
      const id = item.id ?? '';
      if (!isChatOpenAiSlug(id)) continue;
      models.push({
        id,
        name: id,
        provider: 'openai',
        contextWindow: id.includes('gpt-6') ? 400_000 : 128_000,
      });
    }
    return models;
  },

  async validateKey({ apiKey, modelSlug, signal }) {
    const slug = modelSlug || 'gpt-6-luna';
    const def = getModelById(slug);
    const provider = createOpenAI({ apiKey });
    return validateAiSdkStreamProbe({
      model: provider(slug),
      provider: 'openai',
      label: def?.name ?? slug,
      signal,
    });
  },

  stream(params) {
    const provider = createOpenAI({ apiKey: params.apiKey });
    return createAiSdkStreamHandle({
      model: provider(params.modelDef.id),
      streamParams: params,
    });
  },

  complete(params) {
    const provider = createOpenAI({ apiKey: params.apiKey });
    return runAiSdkComplete({
      model: provider(params.modelDef.id),
      completeParams: params,
    });
  },

  normalizeError(err: unknown, requestId?: string) {
    return normalizeProviderError(err, { provider: 'openai', requestId });
  },

  extractUsage(modelId, raw, fallback) {
    return extractStandardUsage(modelId, raw, fallback);
  },
};
