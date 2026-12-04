import { TtlLruCache } from '@/lib/cache/ttl-cache';
import type { CustomProviderItem, WorkspaceItem } from '@/types/ai';
import type { ApiKeyProvider } from '@/types/database';

export const RUNTIME_CACHE_TTL_MS = 60_000;

export interface ProfilePreferences {
  defaultModel: string;
  orchestratorModel: string;
}

export interface EncryptedKeyCacheEntry {
  encryptedKey: string;
  iv: string;
  authTag: string;
}

export const bootstrapCache = new TtlLruCache<WorkspaceItem[]>({
  maxEntries: 500,
  ttlMs: RUNTIME_CACHE_TTL_MS,
});

export const profilePrefsCache = new TtlLruCache<ProfilePreferences>({
  maxEntries: 500,
  ttlMs: RUNTIME_CACHE_TTL_MS,
});

export const byokKeyCache = new TtlLruCache<EncryptedKeyCacheEntry | null>({
  maxEntries: 1000,
  ttlMs: RUNTIME_CACHE_TTL_MS,
});

export const customKeyCache = new TtlLruCache<EncryptedKeyCacheEntry | null>({
  maxEntries: 500,
  ttlMs: RUNTIME_CACHE_TTL_MS,
});

export const customProvidersCache = new TtlLruCache<CustomProviderItem[]>({
  maxEntries: 500,
  ttlMs: RUNTIME_CACHE_TTL_MS,
});

export function invalidateUserBootstrapCache(userId: string): void {
  bootstrapCache.delete(userId);
}

export function invalidateProfilePrefsCache(userId: string): void {
  profilePrefsCache.delete(userId);
}

export function invalidateUserApiKeyCache(
  userId: string,
  provider?: ApiKeyProvider
): void {
  if (provider) {
    byokKeyCache.delete(`${userId}:${provider}`);
  } else {
    byokKeyCache.deleteByPrefix(`${userId}:`);
  }
}

export function invalidateCustomProviderCaches(
  userId: string,
  providerId?: string
): void {
  customProvidersCache.delete(userId);
  if (providerId) {
    customKeyCache.delete(`${userId}:${providerId}`);
  } else {
    customKeyCache.deleteByPrefix(`${userId}:`);
  }
}

export function clearAllRuntimeCaches(): void {
  bootstrapCache.clear();
  profilePrefsCache.clear();
  byokKeyCache.clear();
  customKeyCache.clear();
  customProvidersCache.clear();
}
