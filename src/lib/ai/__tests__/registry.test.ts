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
  selectSmartRouteModel,
} from '../registry';

describe('AI Model Registry', () => {
  it('sets gemini-4-hydrogen as the default everyday model', () => {
    expect(DEFAULT_MODEL_ID).toBe('gemini-4-hydrogen');
    const model = getModelById(DEFAULT_MODEL_ID);
    expect(model).toBeDefined();
    expect(model?.provider).toBe('gemini');
    expect(model?.contextWindow).toBe(1_000_000);
  });

  it('includes verified live Gemini, Groq, Cohere, and OpenRouter free models and excludes retired/unfunded IDs', () => {
    const activeIds = [
      'gemini-4-hydrogen',
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
      'qwen/qwen3.8-27b',
      'allam-2-7b',
      'command-a-03-2025',
      'command-a-plus-05-2026',
      'command-a-vision-07-2025',
      'command-a-reasoning-08-2025',
      'command-r-plus-08-2024',
      'openrouter/free',
      'nvidia/nemotron-3-ultra-550b-a55b:free',
      'nvidia/nemotron-3.5-super-vl:free',
      'nvidia/nemotron-3.5-lightning:free',
    ];
    for (const id of activeIds) {
      expect(getModelById(id)).toBeDefined();
    }

    const catalogIds = MODEL_CATALOG.map((m) => m.id);
    expect(catalogIds).not.toContain('gemini-4-argon');
    expect(catalogIds).not.toContain('gemini-4-neon');
    expect(catalogIds).not.toContain('gemini-4-carbon');
    expect(catalogIds).not.toContain('gemini-3.8-flash');
    expect(catalogIds).not.toContain('gemini-2.5-pro');
    expect(catalogIds).not.toContain('gemini-2.5-flash');
    expect(catalogIds).not.toContain('gemini-2.5-flash-lite');
    expect(catalogIds).not.toContain('gemini-2.0-flash');
    expect(catalogIds).not.toContain('gemini-1.5-pro');
    expect(catalogIds).not.toContain('claude-sonnet-4');
    expect(catalogIds).not.toContain('claude-sonnet-5-5');
    expect(catalogIds).not.toContain('gpt-4o');
    expect(catalogIds).not.toContain('gpt-6.2-sol');
  });

  it('normalizes retired database model IDs cleanly to active replacements', () => {
    expect(normalizeModelId('gemini-2.5-pro')).toBe('gemini-4-hydrogen');
    expect(normalizeModelId('gemini-2.5-flash')).toBe('gemini-3.5-flash');
    expect(normalizeModelId('gemini-3.8-flash')).toBe('gemini-3.5-flash');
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
    const compareModels = getModelsByMode('compare');

    expect(chatModels.some((m) => m.id === 'gemini-4-hydrogen')).toBe(true);
    expect(chatModels.some((m) => m.id === 'gemini-3.5-flash')).toBe(true);
    expect(chatModels.some((m) => m.id === 'gemini-3.5-flash-lite')).toBe(true);
    expect(chatModels.some((m) => m.id === 'auto')).toBe(true);
    expect(compareModels.some((m) => m.id === 'auto')).toBe(false);
  });

  it('resolves non-empty fallback chains for chat models', () => {
    const chain = getFallbackChain('gemini-4-hydrogen');
    expect(chain.length).toBeGreaterThan(0);
    expect(chain.every((m) => m.id !== 'gemini-4-hydrogen')).toBe(true);
  });

  it('has unique IDs, explicit capability flags, and valid SVG icon paths for all catalog entries', () => {
    const ids = new Set(MODEL_CATALOG.map((m) => m.id));
    expect(ids.size).toBe(MODEL_CATALOG.length);
    for (const model of MODEL_CATALOG) {
      expect(typeof model.supportsVision).toBe('boolean');
      expect(typeof model.supportsTools).toBe('boolean');
      expect(model.iconPath.startsWith('/icons/')).toBe(true);
      expect(model.iconPath.endsWith('.svg')).toBe(true);
    }
  });

  it('filters catalog, live-discovered, and local custom models accurately across provider chips', () => {
    const gemini = getModelById('gemini-4-hydrogen')!;
    const claude = getModelById('claude-sonnet-5-5', [], [
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', provider: 'anthropic', contextWindow: 200_000 },
    ])!;
    const llama = getModelById('meta-llama/llama-3.3-70b-instruct', [], [
      { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Llama 3.3 70B', provider: 'openrouter', contextWindow: 128_000 },
    ])!;
    const mistral = getModelById('mistralai/mistral-large', [], [
      { id: 'mistralai/mistral-large', name: 'Mistral Large', provider: 'openrouter', contextWindow: 128_000 },
    ])!;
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

  it('never selects allam-2-7b via Auto-Route or flash-lite fallback for non-Arabic prompts', () => {
    const defaultQuick = selectSmartRouteModel({
      promptText: "Hi, I'm Ethan",
    });
    expect(defaultQuick.intent).toBe('quick_qa');
    expect(defaultQuick.modelId).not.toBe('allam-2-7b');
    expect(defaultQuick.modelId).toBe('openai/gpt-oss-20b');

    for (const routingPolicy of [
      'best_quality',
      'fastest',
      'cheapest',
      'privacy_first',
    ] as const) {
      const routed = selectSmartRouteModel({
        promptText: "Hi, I'm Ethan",
        routingPolicy,
        availableProviders: new Set(['groq']),
      });
      expect(routed.modelId).not.toBe('allam-2-7b');

      const generalRouted = selectSmartRouteModel({
        promptText:
          'Tell me an interesting historical fact about ancient Mediterranean trade routes and maritime navigation in the Bronze Age.',
        routingPolicy,
        availableProviders: new Set(['groq']),
      });
      expect(generalRouted.modelId).not.toBe('allam-2-7b');

      const webRouted = selectSmartRouteModel({
        promptText: 'Latest weather in Seattle',
        tavilyEnabled: true,
        routingPolicy,
        availableProviders: new Set(['groq']),
      });
      expect(webRouted.modelId).not.toBe('allam-2-7b');
    }

    const flashLiteChain = getFallbackChain('gemini-3.5-flash-lite').map(
      (m) => m.id
    );
    expect(flashLiteChain).not.toContain('allam-2-7b');
    expect(flashLiteChain[0]).toBe('openai/gpt-oss-20b');
  });
});
