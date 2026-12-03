import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TtlLruCache } from '../ttl-cache';
import {
  deleteUserApiKey,
  getDecryptedUserApiKey,
  resetMockDbForTests,
  upsertUserApiKey,
} from '@/lib/db/queries';

describe('TtlLruCache & BYOK invalidation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetMockDbForTests();
    process.env.SUPABASE_MOCK_MODE = 'true';
    process.env.BYOK_ENCRYPTION_SECRET =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('expires entries after TTL and evicts least-recently-used keys past capacity', () => {
    const cache = new TtlLruCache<string>({ maxEntries: 16, ttlMs: 60_000 });
    for (let i = 0; i < 16; i += 1) {
      cache.set(`k-${i}`, `v-${i}`);
    }
    // Touch k-0 so k-1 becomes least recently used
    expect(cache.get('k-0')).toBe('v-0');
    cache.set('k-16', 'v-16');

    expect(cache.get('k-0')).toBe('v-0');
    expect(cache.get('k-1')).toBeUndefined();
    expect(cache.size).toBe(16);

    vi.advanceTimersByTime(60_001);
    expect(cache.get('k-0')).toBeUndefined();
  });

  it('invalidates cached BYOK keys immediately on upsert and delete', async () => {
    await upsertUserApiKey({
      userId: 'cache-user-1',
      provider: 'gemini',
      rawKey: 'AIzaSyFirstKeyValue1111',
    });
    expect(await getDecryptedUserApiKey('cache-user-1', 'gemini')).toBe(
      'AIzaSyFirstKeyValue1111'
    );

    await upsertUserApiKey({
      userId: 'cache-user-1',
      provider: 'gemini',
      rawKey: 'AIzaSyUpdatedKeyValue2222',
    });
    expect(await getDecryptedUserApiKey('cache-user-1', 'gemini')).toBe(
      'AIzaSyUpdatedKeyValue2222'
    );

    await deleteUserApiKey('cache-user-1', 'gemini');
    expect(await getDecryptedUserApiKey('cache-user-1', 'gemini')).toBeNull();
  });
});
