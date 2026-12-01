import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMPARE_MODELS,
  DEFAULT_MODEL_ID,
  MODEL_CATALOG,
  getFallbackChain,
  getModelById,
  getModelsByMode,
} from '../registry';

describe('AI Model Registry', () => {
  it('sets gemini-4-carbon as the default flagship model', () => {
    expect(DEFAULT_MODEL_ID).toBe('gemini-4-carbon');
    const model = getModelById(DEFAULT_MODEL_ID);
    expect(model).toBeDefined();
    expect(model?.provider).toBe('gemini');
    expect(model?.contextWindow).toBe(1_000_000);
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

    expect(chatModels.some((m) => m.id === 'gemini-4-carbon')).toBe(true);
    expect(chatModels.some((m) => m.id === 'gemini-3.8-flash')).toBe(true);
    expect(chatModels.some((m) => m.id === 'gemini-4-hydrogen')).toBe(true);
    expect(chatModels.some((m) => m.id === 'gemini-3.5-flash-lite')).toBe(true);
    expect(chatModels.some((m) => m.id === 'kling-v1.6')).toBe(false);
    expect(studioModels.map((m) => m.id)).toEqual(['kling-v1.6']);
  });

  it('resolves non-empty fallback chains for chat models', () => {
    const chain = getFallbackChain('claude-sonnet-4');
    expect(chain.length).toBeGreaterThan(0);
    expect(chain.every((m) => m.id !== 'claude-sonnet-4')).toBe(true);
  });

  it('has unique IDs and valid SVG icon paths for all catalog entries', () => {
    const ids = new Set(MODEL_CATALOG.map((m) => m.id));
    expect(ids.size).toBe(MODEL_CATALOG.length);
    for (const model of MODEL_CATALOG) {
      expect(model.iconPath.startsWith('/icons/')).toBe(true);
      expect(model.iconPath.endsWith('.svg')).toBe(true);
    }
  });
});
