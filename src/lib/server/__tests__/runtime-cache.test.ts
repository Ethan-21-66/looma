import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bootstrapCache,
  byokKeyCache,
  clearAllRuntimeCaches,
  customKeyCache,
  customProvidersCache,
  invalidateCustomProviderCaches,
  invalidateProfilePrefsCache,
  invalidateUserApiKeyCache,
  invalidateUserBootstrapCache,
  profilePrefsCache,
  RUNTIME_CACHE_TTL_MS,
} from '@/lib/server/runtime-cache';

describe('server/runtime-cache', () => {
  afterEach(() => {
    clearAllRuntimeCaches();
    vi.useRealTimers();
  });

  it('uses a 60-second TTL and supports cache hits, negative null caching, plus prefix invalidation', () => {
    expect(RUNTIME_CACHE_TTL_MS).toBe(60_000);

    const encGem = { encryptedKey: 'enc1', iv: 'iv1', authTag: 'tag1' };
    const encOai = { encryptedKey: 'enc2', iv: 'iv2', authTag: 'tag2' };
    const encOther = { encryptedKey: 'enc3', iv: 'iv3', authTag: 'tag3' };

    byokKeyCache.set('user_1:gemini', encGem);
    byokKeyCache.set('user_1:openai', encOai);
    byokKeyCache.set('user_10:gemini', encOther);
    byokKeyCache.set('user_neg:gemini', null);

    expect(byokKeyCache.get('user_1:gemini')).toEqual(encGem);
    expect(byokKeyCache.get('user_neg:gemini')).toBeNull();
    expect(byokKeyCache.get('user_missing:gemini')).toBeUndefined();

    invalidateUserApiKeyCache('user_1', 'gemini');
    expect(byokKeyCache.get('user_1:gemini')).toBeUndefined();
    expect(byokKeyCache.get('user_1:openai')).toEqual(encOai);

    invalidateUserApiKeyCache('user_1');
    expect(byokKeyCache.get('user_1:openai')).toBeUndefined();
    expect(byokKeyCache.get('user_10:gemini')).toEqual(encOther);
  });

  it('expires entries automatically at 60 seconds', () => {
    vi.useFakeTimers();
    bootstrapCache.set('user_ttl', [
      {
        id: 'ws-general',
        name: 'General',
        icon: 'folder',
        color: '#E04422',
        systemPrompt: null,
        sortOrder: 0,
      },
    ]);

    expect(bootstrapCache.get('user_ttl')).toHaveLength(1);
    vi.advanceTimersByTime(59_999);
    expect(bootstrapCache.get('user_ttl')).toHaveLength(1);
    vi.advanceTimersByTime(2);
    expect(bootstrapCache.get('user_ttl')).toBeUndefined();
  });

  it('invalidates bootstrap, profile prefs, and custom provider caches independently (with and without providerId)', () => {
    profilePrefsCache.set('user_a', {
      defaultModel: 'gemini-4-hydrogen',
      orchestratorModel: 'gemini-3.5-flash-lite',
      privacyMode: false,
      routingPolicy: 'best_quality',
      budgetCapUsd: null,
      dailyBudgetCapUsd: null,
    });
    customProvidersCache.set('user_a', []);
    customKeyCache.set('user_a:prov_1', {
      encryptedKey: 'c1',
      iv: 'i1',
      authTag: 't1',
    });
    customKeyCache.set('user_a:prov_2', {
      encryptedKey: 'c2',
      iv: 'i2',
      authTag: 't2',
    });
    customKeyCache.set('user_a2:prov_1', {
      encryptedKey: 'c3',
      iv: 'i3',
      authTag: 't3',
    });

    invalidateProfilePrefsCache('user_a');
    expect(profilePrefsCache.get('user_a')).toBeUndefined();

    invalidateCustomProviderCaches('user_a', 'prov_1');
    expect(customProvidersCache.get('user_a')).toBeUndefined();
    expect(customKeyCache.get('user_a:prov_1')).toBeUndefined();
    expect(customKeyCache.get('user_a:prov_2')).toBeDefined();

    invalidateCustomProviderCaches('user_a');
    expect(customKeyCache.get('user_a:prov_2')).toBeUndefined();
    expect(customKeyCache.get('user_a2:prov_1')).toBeDefined();

    bootstrapCache.set('user_a', []);
    invalidateUserBootstrapCache('user_a');
    expect(bootstrapCache.get('user_a')).toBeUndefined();
  });
});
