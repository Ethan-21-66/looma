import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMPARE_MODELS,
  DEFAULT_MODEL_ID,
  MODEL_CATALOG,
  customModelToDefinition,
  getFallbackChain,
  getModelById,
  getModelsByMode,
  matchesProviderFilter,
  normalizeModelId,
} from '../registry';

describe('AI Model Registry', () => {
  it('sets gemini-4-hydrogen as the default everyday model', () => {
    expect(DEFAULT_MODEL_ID).toBe('gemini-4-hydrogen');
    const model = getModelById(DEFAULT_MODEL_ID);
    expect(model).toBeDefined();
    expect(model?.provider).toBe('gemini');
    expect(model?.contextWindow).toBe(1_000_000);
  });

  it('includes all active official Gemini, OpenAI, and Anthropic 5.5 models and excludes retired IDs', () => {
    const activeIds = [
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gpt-6.2-sol',
      'gpt-6.2-astra',
      'gpt-6.1-terra',
      'gpt-6-luna',
      'claude-sonnet-5-5',
      'claude-opus-5-5',
      'claude-haiku-5-5',
    ];
    for (const id of activeIds) {
      expect(getModelById(id)).toBeDefined();
    }

    const catalogIds = MODEL_CATALOG.map((m) => m.id);
    expect(catalogIds).not.toContain('gemini-4-argon');
    expect(catalogIds).not.toContain('gemini-2.5-pro');
    expect(catalogIds).not.toContain('gemini-2.5-flash');
    expect(catalogIds).not.toContain('gemini-2.5-flash-lite');
    expect(catalogIds).not.toContain('gemini-2.0-flash');
    expect(catalogIds).not.toContain('gemini-1.5-pro');
    expect(catalogIds).not.toContain('claude-sonnet-4');
    expect(catalogIds).not.toContain('gpt-4o');
  });

  it('normalizes retired database model IDs cleanly to active replacements', () => {
    expect(normalizeModelId('gemini-2.5-pro')).toBe('gemini-4-hydrogen');
    expect(normalizeModelId('gemini-2.5-flash')).toBe('gemini-4-hydrogen');
    expect(normalizeModelId('gemini-4-argon')).toBe('gemini-4-hydrogen');
    expect(normalizeModelId('claude-sonnet-4')).toBe('gemini-4-hydrogen');
    expect(normalizeModelId('gpt-4o')).toBe('gemini-4-hydrogen');
    expect(normalizeModelId('auto-route')).toBe('auto');
    expect(normalizeModelId(undefined)).toBe('gemini-4-hydrogen');
  });

  it('provides valid default compare models', () => {
    expect(DEFAULT_COMPARE_MODELS).toHaveLength(2);
    for (const id of DEFAULT_COMPARE_MODELS) {
      expect(getModelById(id)).toBeDefined();
    }
  });

  it('filters models by workspace mode', () => {
    const chatModels = getModelsByMode('chat');
    const studioModels = getModelsByMode('studio');

    expect(chatModels.some((m) => m.id === 'gemini-4-hydrogen')).toBe(true);
    expect(chatModels.some((m) => m.id === 'gemini-4-neon')).toBe(true);
    expect(chatModels.some((m) => m.id === 'gemini-4-carbon')).toBe(true);
    expect(chatModels.some((m) => m.id === 'claude-sonnet-5-5')).toBe(true);
    expect(chatModels.some((m) => m.id === 'gemini-3.8-flash')).toBe(true);
    expect(chatModels.some((m) => m.id === 'gemini-3.5-flash-lite')).toBe(true);
    expect(chatModels.some((m) => m.id === 'kling-v1.6')).toBe(false);
    expect(studioModels.map((m) => m.id)).toEqual(['kling-v1.6']);
  });

  it('resolves non-empty fallback chains for chat models', () => {
    const chain = getFallbackChain('claude-sonnet-5-5');
    expect(chain.length).toBeGreaterThan(0);
    expect(chain.every((m) => m.id !== 'claude-sonnet-5-5')).toBe(true);
  });

  it('has unique IDs and valid SVG icon paths for all catalog entries', () => {
    const ids = new Set(MODEL_CATALOG.map((m) => m.id));
    expect(ids.size).toBe(MODEL_CATALOG.length);
    for (const model of MODEL_CATALOG) {
      expect(model.iconPath.startsWith('/icons/')).toBe(true);
      expect(model.iconPath.endsWith('.svg')).toBe(true);
    }
  });

  it('filters catalog and local custom models accurately across provider chips', () => {
    const gemini = getModelById('gemini-4-hydrogen')!;
    const claude = getModelById('claude-sonnet-5-5')!;
    const llama = getModelById('meta-llama/llama-3.3-70b-instruct')!;
    const mistral = getModelById('mistralai/mistral-large')!;
    const localOllama = customModelToDefinition({
      id: 'custom:local-llama',
      providerId: 'prov-1',
      providerName: 'Ollama Local',
      baseUrl: 'http://localhost:11434/v1',
      modelSlug: 'qwen2.5:14b',
      displayName: 'Qwen 2.5 Local',
      contextWindow: 32768,
      supportsVision: false,
      isEnabled: true,
      hasApiKey: false,
    });

    expect(matchesProviderFilter(gemini, 'google')).toBe(true);
    expect(matchesProviderFilter(claude, 'anthropic')).toBe(true);
    expect(matchesProviderFilter(llama, 'meta')).toBe(true);
    expect(matchesProviderFilter(mistral, 'mistral')).toBe(true);
    expect(matchesProviderFilter(mistral, 'openrouter')).toBe(true);
    expect(matchesProviderFilter(localOllama, 'local')).toBe(true);
    expect(matchesProviderFilter(gemini, 'anthropic')).toBe(false);
  });
});
