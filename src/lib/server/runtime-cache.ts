import { TtlLruCache } from '@/lib/cache/ttl-cache';
import type {
  CustomProviderItem,
  LiveFetchedModel,
  ProviderStatusSummary,
  RoutingPolicy,
  WorkspaceItem,
} from '@/types/ai';
import type { ApiKeyProvider } from '@/types/database';

export const RUNTIME_CACHE_TTL_MS = 60_000;
export const LIVE_MODELS_SWR_TTL_MS = 5 * 60_000;

export interface ProfilePreferences {
  defaultModel: string;
  orchestratorModel: string;
  privacyMode: boolean;
  routingPolicy: RoutingPolicy;
  budgetCapUsd: number | null;
  dailyBudgetCapUsd: number | null;
  onboardingCompleted?: boolean;
  ambientMotion?: boolean;
  reducedMotionOverride?: boolean;
  themePreference?: 'dark' | 'light' | null;
}

export interface EncryptedKeyCacheEntry {
  encryptedKey: string;
  iv: string;
  authTag: string;
  keyVersion?: number;
  updatedAt?: string;
}

export interface LiveDiscoveryCacheEntry {
  models: LiveFetchedModel[];
  liveKeyUsed: boolean;
  errors: string[];
  providerStatuses: Record<string, ProviderStatusSummary>;
  fetchedAt: string;
  expiresAtMs: number;
}

export function buildByokCacheKey(
  userId: string,
  provider: ApiKeyProvider,
  keyVersion = 1,
  updatedAt = ''
): string {
  return `${userId}:${provider}:${keyVersion}:${updatedAt}`;
}

export function buildCustomKeyCacheKey(
  userId: string,
  providerId: string,
  keyVersion = 1,
  updatedAt = ''
): string {
  return `${userId}:${providerId}:${keyVersion}:${updatedAt}`;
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

export const liveModelsCache = new TtlLruCache<LiveDiscoveryCacheEntry>({
  maxEntries: 500,
  ttlMs: LIVE_MODELS_SWR_TTL_MS * 2,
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
    byokKeyCache.deleteByPrefix(`${userId}:${provider}:`);
    byokKeyCache.delete(`${userId}:${provider}`);
  } else {
    byokKeyCache.deleteByPrefix(`${userId}:`);
  }
  liveModelsCache.deleteByPrefix(`${userId}:`);
}

export function invalidateCustomProviderCaches(
  userId: string,
  providerId?: string
): void {
  customProvidersCache.delete(userId);
  liveModelsCache.deleteByPrefix(`${userId}:`);
  if (providerId) {
    customKeyCache.deleteByPrefix(`${userId}:${providerId}:`);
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
  liveModelsCache.clear();
}
