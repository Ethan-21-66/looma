import type { CustomModelItem, CustomProviderItem } from '@/types/ai';
import type {
  ApiKeyProvider,
  CustomModelRow,
  CustomProviderRow,
} from '@/types/database';
import { decryptApiKey, encryptApiKey } from '@/lib/security/encryption';
import {
  buildByokCacheKey,
  buildCustomKeyCacheKey,
  byokKeyCache,
  customKeyCache,
  customProvidersCache,
  invalidateCustomProviderCaches,
  invalidateUserApiKeyCache,
} from '@/lib/server/runtime-cache';
import { isSupabaseMockMode } from '../env';
import { createAdminSupabaseClient } from '../supabase-admin';
import { ensureUserBootstrap } from './profile';
import { mockDb, type UserApiKeySummary } from './shared';

const {
  apiKeys: mockApiKeys,
  encryptedKeyRows: mockEncryptedKeyRows,
  customProviders: mockCustomProviders,
  customModels: mockCustomModels,
} = mockDb;

const CUSTOM_PROVIDER_COLUMNS =
  'id, user_id, name, base_url, encrypted_key, iv, auth_tag, key_hint, created_at, updated_at';
const CUSTOM_MODEL_COLUMNS =
  'id, provider_id, user_id, model_slug, display_name, context_window, supports_vision, is_enabled, created_at';

export async function getDecryptedUserApiKey(
  userId: string,
  provider: ApiKeyProvider
): Promise<string | null> {
  const compositeKey = `${userId}:${provider}`;
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const mockKey = mockApiKeys.get(compositeKey);
    if (mockKey) {
      return mockKey;
    }

    const mockEncrypted = mockEncryptedKeyRows.get(compositeKey);
    if (mockEncrypted && mockEncrypted.is_valid) {
      try {
        return decryptApiKey({
          encryptedKey: mockEncrypted.encrypted_key,
          iv: mockEncrypted.iv,
          authTag: mockEncrypted.auth_tag,
        });
      } catch {
        return null;
      }
    }
    return null;
  }

  const { data, error } = await admin
    .from('user_api_keys')
    .select('encrypted_key, iv, auth_tag, is_valid, key_version, updated_at')
    .eq('user_id', userId)
    .eq('provider', provider)
    .maybeSingle();

  if (error) {
    // Transient Supabase failure: do not negative-cache null
    return null;
  }

  if (!data || !data.is_valid) {
    byokKeyCache.deleteByPrefix(`${compositeKey}:`);
    return null;
  }

  const versionedCacheKey = buildByokCacheKey(
    userId,
    provider,
    data.key_version ?? 1,
    data.updated_at
  );
  const cached = byokKeyCache.get(versionedCacheKey);
  if (cached) {
    try {
      return decryptApiKey(cached);
    } catch {
      byokKeyCache.delete(versionedCacheKey);
    }
  }

  const entry = {
    encryptedKey: data.encrypted_key,
    iv: data.iv,
    authTag: data.auth_tag,
    keyVersion: data.key_version ?? 1,
    updatedAt: data.updated_at,
  };
  try {
    const decrypted = decryptApiKey(entry);
    byokKeyCache.deleteByPrefix(`${compositeKey}:`);
    byokKeyCache.set(versionedCacheKey, entry);
    return decrypted;
  } catch (err) {
    console.error(`Failed to decrypt BYOK key for ${provider}:`, err);
    return null;
  }
}

export async function listUserApiKeySummaries(
  userId: string
): Promise<UserApiKeySummary[]> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const rows: UserApiKeySummary[] = [];
    for (const [compositeKey, row] of mockEncryptedKeyRows.entries()) {
      if (compositeKey.startsWith(`${userId}:`)) {
        rows.push({
          provider: row.provider,
          keyHint: row.key_hint,
          keyVersion: row.key_version,
          isValid: row.is_valid,
          updatedAt: row.updated_at,
        });
      }
    }
    return rows;
  }

  const { data, error } = await admin
    .from('user_api_keys')
    .select('provider, key_hint, key_version, is_valid, updated_at')
    .eq('user_id', userId);

  if (error || !data) {
    return [];
  }

  return data.map((row) => ({
    provider: row.provider,
    keyHint: row.key_hint,
    keyVersion: row.key_version ?? 1,
    isValid: row.is_valid,
    updatedAt: row.updated_at,
  }));
}

export async function upsertUserApiKey(params: {
  userId: string;
  provider: ApiKeyProvider;
  rawKey: string;
}): Promise<UserApiKeySummary> {
  const encrypted = encryptApiKey(params.rawKey);
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  invalidateUserApiKeyCache(params.userId, params.provider);

  if (!admin || isSupabaseMockMode()) {
    const prev = mockEncryptedKeyRows.get(`${params.userId}:${params.provider}`);
    const nextVersion = (prev?.key_version ?? 0) + 1;
    mockEncryptedKeyRows.set(`${params.userId}:${params.provider}`, {
      provider: params.provider,
      encrypted_key: encrypted.encryptedKey,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag,
      key_hint: encrypted.keyHint,
      key_version: nextVersion,
      is_valid: true,
      updated_at: now,
    });
    mockApiKeys.delete(`${params.userId}:${params.provider}`);
    byokKeyCache.set(
      buildByokCacheKey(params.userId, params.provider, nextVersion, now),
      {
        encryptedKey: encrypted.encryptedKey,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        keyVersion: nextVersion,
        updatedAt: now,
      }
    );
    return {
      provider: params.provider,
      keyHint: encrypted.keyHint,
      keyVersion: nextVersion,
      isValid: true,
      updatedAt: now,
    };
  }

  const { data: existingRow } = await admin
    .from('user_api_keys')
    .select('key_version')
    .eq('user_id', params.userId)
    .eq('provider', params.provider)
    .maybeSingle();

  const nextVersion = (existingRow?.key_version ?? 0) + 1;
  const { error } = await admin.from('user_api_keys').upsert(
    {
      user_id: params.userId,
      provider: params.provider,
      encrypted_key: encrypted.encryptedKey,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag,
      key_hint: encrypted.keyHint,
      key_version: nextVersion,
      is_valid: true,
      updated_at: now,
    },
    { onConflict: 'user_id,provider' }
  );

  if (error) {
    if (error.message.includes('key_version')) {
      const retry = await admin.from('user_api_keys').upsert(
        {
          user_id: params.userId,
          provider: params.provider,
          encrypted_key: encrypted.encryptedKey,
          iv: encrypted.iv,
          auth_tag: encrypted.authTag,
          key_hint: encrypted.keyHint,
          is_valid: true,
          updated_at: now,
        },
        { onConflict: 'user_id,provider' }
      );
      if (retry.error) {
        throw new Error(`Failed to store BYOK key: ${retry.error.message}`);
      }
    } else {
      throw new Error(`Failed to store BYOK key: ${error.message}`);
    }
  }

  byokKeyCache.set(
    buildByokCacheKey(params.userId, params.provider, nextVersion, now),
    {
      encryptedKey: encrypted.encryptedKey,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      keyVersion: nextVersion,
      updatedAt: now,
    }
  );

  return {
    provider: params.provider,
    keyHint: encrypted.keyHint,
    keyVersion: nextVersion,
    isValid: true,
    updatedAt: now,
  };
}

export async function deleteUserApiKey(
  userId: string,
  provider: ApiKeyProvider
): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    mockEncryptedKeyRows.delete(`${userId}:${provider}`);
    mockApiKeys.delete(`${userId}:${provider}`);
    invalidateUserApiKeyCache(userId, provider);
    return;
  }

  const { error } = await admin
    .from('user_api_keys')
    .delete()
    .eq('user_id', userId)
    .eq('provider', provider);

  invalidateUserApiKeyCache(userId, provider);

  if (error) {
    throw new Error(`Failed to delete BYOK key: ${error.message}`);
  }
}

export async function listCustomProvidersWithModels(
  userId: string
): Promise<CustomProviderItem[]> {
  const cached = customProvidersCache.get(userId);
  if (cached) {
    return cached;
  }

  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const providers = mockCustomProviders.get(userId) ?? [];
    const models = mockCustomModels.get(userId) ?? [];
    const items = providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      baseUrl: provider.base_url,
      keyHint: provider.key_hint,
      hasApiKey: Boolean(provider.encrypted_key),
      models: models
        .filter((m) => m.provider_id === provider.id && m.is_enabled)
        .map((m) => ({
          id: `custom:${m.id}`,
          providerId: provider.id,
          providerName: provider.name,
          baseUrl: provider.base_url,
          modelSlug: m.model_slug,
          displayName: m.display_name,
          contextWindow: m.context_window,
          supportsVision: m.supports_vision,
          isEnabled: m.is_enabled,
          hasApiKey: Boolean(provider.encrypted_key),
        })),
    }));
    customProvidersCache.set(userId, items);
    return items;
  }

  const [{ data: providers, error: providersErr }, { data: models, error: modelsErr }] =
    await Promise.all([
      admin
        .from('custom_providers')
        .select(CUSTOM_PROVIDER_COLUMNS)
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
      admin
        .from('custom_models')
        .select(CUSTOM_MODEL_COLUMNS)
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
    ]);

  if (providersErr || modelsErr) {
    return [];
  }

  const safeProviders = providers ?? [];
  const safeModels = models ?? [];

  const items = safeProviders.map((provider) => ({
    id: provider.id,
    name: provider.name,
    baseUrl: provider.base_url,
    keyHint: provider.key_hint,
    hasApiKey: Boolean(provider.encrypted_key),
    models: safeModels
      .filter((m) => m.provider_id === provider.id && m.is_enabled)
      .map((m) => ({
        id: `custom:${m.id}`,
        providerId: provider.id,
        providerName: provider.name,
        baseUrl: provider.base_url,
        modelSlug: m.model_slug,
        displayName: m.display_name,
        contextWindow: m.context_window,
        supportsVision: m.supports_vision,
        isEnabled: m.is_enabled,
        hasApiKey: Boolean(provider.encrypted_key),
      })),
  }));
  customProvidersCache.set(userId, items);
  return items;
}

export async function createCustomProvider(params: {
  userId: string;
  name: string;
  baseUrl: string;
  rawApiKey?: string;
}): Promise<CustomProviderItem> {
  await ensureUserBootstrap(params.userId);
  const now = new Date().toISOString();
  const encrypted =
    params.rawApiKey && params.rawApiKey.trim().length > 0
      ? encryptApiKey(params.rawApiKey.trim())
      : null;

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const existing = mockCustomProviders.get(params.userId) ?? [];
    const created: CustomProviderRow = {
      id: crypto.randomUUID(),
      user_id: params.userId,
      name: params.name.trim(),
      base_url: params.baseUrl,
      encrypted_key: encrypted?.encryptedKey ?? null,
      iv: encrypted?.iv ?? null,
      auth_tag: encrypted?.authTag ?? null,
      key_hint: encrypted?.keyHint ?? null,
      created_at: now,
      updated_at: now,
    };
    mockCustomProviders.set(params.userId, [...existing, created]);
    invalidateCustomProviderCaches(params.userId, created.id);
    return {
      id: created.id,
      name: created.name,
      baseUrl: created.base_url,
      keyHint: created.key_hint,
      hasApiKey: Boolean(created.encrypted_key),
      models: [],
    };
  }

  const { data, error } = await admin
    .from('custom_providers')
    .insert({
      user_id: params.userId,
      name: params.name.trim(),
      base_url: params.baseUrl,
      encrypted_key: encrypted?.encryptedKey ?? null,
      iv: encrypted?.iv ?? null,
      auth_tag: encrypted?.authTag ?? null,
      key_hint: encrypted?.keyHint ?? null,
    })
    .select(CUSTOM_PROVIDER_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to save custom provider: ${error?.message ?? 'unknown'}`
    );
  }

  invalidateCustomProviderCaches(params.userId, data.id);

  return {
    id: data.id,
    name: data.name,
    baseUrl: data.base_url,
    keyHint: data.key_hint,
    hasApiKey: Boolean(data.encrypted_key),
    models: [],
  };
}

export async function deleteCustomProvider(
  userId: string,
  providerId: string
): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const providers = mockCustomProviders.get(userId) ?? [];
    mockCustomProviders.set(
      userId,
      providers.filter((p) => p.id !== providerId)
    );
    const models = mockCustomModels.get(userId) ?? [];
    mockCustomModels.set(
      userId,
      models.filter((m) => m.provider_id !== providerId)
    );
    invalidateCustomProviderCaches(userId, providerId);
    return;
  }

  const { error } = await admin
    .from('custom_providers')
    .delete()
    .eq('id', providerId)
    .eq('user_id', userId);

  invalidateCustomProviderCaches(userId, providerId);

  if (error) {
    throw new Error(`Failed to delete custom provider: ${error.message}`);
  }
}

export async function createCustomModel(params: {
  userId: string;
  providerId: string;
  modelSlug: string;
  displayName: string;
  contextWindow?: number;
  supportsVision?: boolean;
}): Promise<CustomModelItem> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const providers = mockCustomProviders.get(params.userId) ?? [];
    const provider = providers.find((p) => p.id === params.providerId);
    if (!provider) {
      throw new Error('Custom provider not found.');
    }
    const existing = mockCustomModels.get(params.userId) ?? [];
    const created: CustomModelRow = {
      id: crypto.randomUUID(),
      provider_id: provider.id,
      user_id: params.userId,
      model_slug: params.modelSlug.trim(),
      display_name: params.displayName.trim(),
      context_window: params.contextWindow ?? 128_000,
      supports_vision: Boolean(params.supportsVision),
      is_enabled: true,
      created_at: now,
    };
    mockCustomModels.set(params.userId, [...existing, created]);
    invalidateCustomProviderCaches(params.userId);
    return {
      id: `custom:${created.id}`,
      providerId: provider.id,
      providerName: provider.name,
      baseUrl: provider.base_url,
      modelSlug: created.model_slug,
      displayName: created.display_name,
      contextWindow: created.context_window,
      supportsVision: created.supports_vision,
      isEnabled: true,
      hasApiKey: Boolean(provider.encrypted_key),
    };
  }

  const { data: provider } = await admin
    .from('custom_providers')
    .select(CUSTOM_PROVIDER_COLUMNS)
    .eq('id', params.providerId)
    .eq('user_id', params.userId)
    .maybeSingle();

  if (!provider) {
    throw new Error('Custom provider not found.');
  }

  const { data, error } = await admin
    .from('custom_models')
    .insert({
      provider_id: provider.id,
      user_id: params.userId,
      model_slug: params.modelSlug.trim(),
      display_name: params.displayName.trim(),
      context_window: params.contextWindow ?? 128_000,
      supports_vision: Boolean(params.supportsVision),
      is_enabled: true,
    })
    .select(CUSTOM_MODEL_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to add custom model: ${error?.message ?? 'unknown'}`
    );
  }

  invalidateCustomProviderCaches(params.userId);

  return {
    id: `custom:${data.id}`,
    providerId: provider.id,
    providerName: provider.name,
    baseUrl: provider.base_url,
    modelSlug: data.model_slug,
    displayName: data.display_name,
    contextWindow: data.context_window,
    supportsVision: data.supports_vision,
    isEnabled: data.is_enabled,
    hasApiKey: Boolean(provider.encrypted_key),
  };
}

export async function deleteCustomModel(
  userId: string,
  modelIdOrPrefixed: string
): Promise<void> {
  const rawId = modelIdOrPrefixed.startsWith('custom:')
    ? modelIdOrPrefixed.slice(7)
    : modelIdOrPrefixed;
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const models = mockCustomModels.get(userId) ?? [];
    mockCustomModels.set(
      userId,
      models.filter((m) => m.id !== rawId)
    );
    invalidateCustomProviderCaches(userId);
    return;
  }

  const { error } = await admin
    .from('custom_models')
    .delete()
    .eq('id', rawId)
    .eq('user_id', userId);

  invalidateCustomProviderCaches(userId);

  if (error) {
    throw new Error(`Failed to delete custom model: ${error.message}`);
  }
}

export async function getDecryptedCustomProviderKey(
  userId: string,
  providerId: string
): Promise<string | null> {
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const provider = (mockCustomProviders.get(userId) ?? []).find(
      (p) => p.id === providerId
    );
    if (
      !provider?.encrypted_key ||
      !provider.iv ||
      !provider.auth_tag
    ) {
      return null;
    }
    try {
      return decryptApiKey({
        encryptedKey: provider.encrypted_key,
        iv: provider.iv,
        authTag: provider.auth_tag,
      });
    } catch {
      return null;
    }
  }

  const primary = await admin
    .from('custom_providers')
    .select('encrypted_key, iv, auth_tag, key_version, updated_at')
    .eq('id', providerId)
    .eq('user_id', userId)
    .maybeSingle();

  let rowData = primary.data as {
    encrypted_key: string | null;
    iv: string | null;
    auth_tag: string | null;
    key_version?: number;
    updated_at?: string;
  } | null;

  if (primary.error) {
    const legacy = await admin
      .from('custom_providers')
      .select('encrypted_key, iv, auth_tag')
      .eq('id', providerId)
      .eq('user_id', userId)
      .maybeSingle();
    if (legacy.error) return null;
    rowData = legacy.data;
  }

  const cacheKey = buildCustomKeyCacheKey(
    userId,
    providerId,
    rowData?.key_version ?? 1,
    rowData?.updated_at ?? ''
  );

  const cached = customKeyCache.get(cacheKey);
  if (cached !== undefined) {
    if (cached === null) return null;
    try {
      return decryptApiKey(cached);
    } catch {
      return null;
    }
  }

  if (!rowData?.encrypted_key || !rowData.iv || !rowData.auth_tag) {
    customKeyCache.set(cacheKey, null);
    return null;
  }

  const entry = {
    encryptedKey: rowData.encrypted_key,
    iv: rowData.iv,
    authTag: rowData.auth_tag,
    keyVersion: rowData.key_version,
    updatedAt: rowData.updated_at,
  };
  try {
    const decrypted = decryptApiKey(entry);
    customKeyCache.set(cacheKey, entry);
    return decrypted;
  } catch (err) {
    console.error(`Failed to decrypt custom provider key (${providerId}):`, err);
    return null;
  }
}
