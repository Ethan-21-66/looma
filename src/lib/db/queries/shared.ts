import type { WorkspaceItem } from '@/types/ai';
import type {
  ApiKeyProvider,
  ArenaEvalRow,
  ArtifactRow,
  ArtifactVersionRow,
  CustomModelRow,
  CustomProviderRow,
  DocumentChunkRow,
  MessageRow,
  ProfileRow,
  PromptPresetRow,
  RoutingLogRow,
  StudioJobRow,
  ThreadMode,
  ThreadRow,
  UsageLedgerRow,
  WorkspaceRow,
} from '@/types/database';
import {
  byokKeyCache,
  clearAllRuntimeCaches,
  invalidateCustomProviderCaches,
  invalidateProfilePrefsCache,
  invalidateUserApiKeyCache,
  invalidateUserBootstrapCache,
  type ProfilePreferences,
} from '@/lib/server/runtime-cache';

export type { ProfilePreferences };
export {
  invalidateCustomProviderCaches,
  invalidateProfilePrefsCache,
  invalidateUserApiKeyCache,
  invalidateUserBootstrapCache,
};

export interface ThreadSummary {
  id: string;
  workspace_id: string | null;
  title: string;
  mode: ThreadMode;
  active_model: string;
  is_pinned: boolean;
  updated_at: string;
}

export interface ClerkUserSyncInput {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
}

export interface HealthCheckResult {
  ok: boolean;
  status: 'healthy' | 'degraded';
  database: 'connected' | 'mocked' | 'error';
  mode: 'live' | 'local-fallback';
  message: string;
  timestamp: string;
}

export interface DocumentChunkMatch {
  id: string;
  file_name: string;
  content: string;
  similarity: number;
}

export interface UserApiKeySummary {
  provider: ApiKeyProvider;
  keyHint: string;
  keyVersion?: number;
  isValid: boolean;
  updatedAt: string;
}

export interface MockEncryptedKeyRow {
  provider: ApiKeyProvider;
  encrypted_key: string;
  iv: string;
  auth_tag: string;
  key_hint: string;
  key_version: number;
  is_valid: boolean;
  updated_at: string;
}

export const WORKSPACE_COLUMNS =
  'id, user_id, name, icon, color, system_prompt, sort_order, created_at, updated_at';

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Shared singleton in-memory mock store used only when SUPABASE_MOCK_MODE=true
// or Supabase env vars are placeholders.
export const mockDb = {
  profiles: new Map<string, ProfileRow>(),
  workspaces: new Map<string, WorkspaceRow[]>(),
  threads: new Map<string, ThreadRow>(),
  messages: new Map<string, MessageRow[]>(),
  apiKeys: new Map<string, string>(),
  encryptedKeyRows: new Map<string, MockEncryptedKeyRow>(),
  storageFiles: new Map<string, { contentType: string; bytes: Uint8Array }>(),
  documentChunks: new Map<string, DocumentChunkRow[]>(),
  customProviders: new Map<string, CustomProviderRow[]>(),
  customModels: new Map<string, CustomModelRow[]>(),
  arenaEvals: new Map<string, ArenaEvalRow[]>(),
  routingLogRows: new Map<string, RoutingLogRow[]>(),
  usageLedgerRows: new Map<string, UsageLedgerRow[]>(),
  studioJobs: new Map<string, StudioJobRow>(),
  promptPresets: new Map<string, PromptPresetRow[]>(),
  artifacts: new Map<string, ArtifactRow>(),
  artifactVersions: new Map<string, ArtifactVersionRow[]>(),
  inFlightBootstraps: new Map<string, Promise<WorkspaceItem[]>>(),
};

export function toWorkspaceItem(row: WorkspaceRow): WorkspaceItem {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    color: row.color,
    systemPrompt: row.system_prompt,
    sortOrder: row.sort_order,
  };
}

export function resetMockDbForTests(): void {
  mockDb.profiles.clear();
  mockDb.workspaces.clear();
  mockDb.threads.clear();
  mockDb.messages.clear();
  mockDb.apiKeys.clear();
  mockDb.encryptedKeyRows.clear();
  mockDb.storageFiles.clear();
  mockDb.documentChunks.clear();
  mockDb.customProviders.clear();
  mockDb.customModels.clear();
  mockDb.arenaEvals.clear();
  mockDb.routingLogRows.clear();
  mockDb.usageLedgerRows.clear();
  mockDb.studioJobs.clear();
  mockDb.promptPresets.clear();
  mockDb.artifacts.clear();
  mockDb.artifactVersions.clear();
  mockDb.inFlightBootstraps.clear();
  clearAllRuntimeCaches();
}

export function setMockUserApiKeyForTests(
  userId: string,
  provider: ApiKeyProvider,
  apiKey: string
): void {
  const cacheKey = `${userId}:${provider}`;
  mockDb.apiKeys.set(cacheKey, apiKey);
  byokKeyCache.delete(cacheKey);
}

export function getMockDbSnapshot(): {
  profiles: ProfileRow[];
  workspaces: WorkspaceRow[];
  threads: ThreadRow[];
  messages: MessageRow[];
  chunks: DocumentChunkRow[];
} {
  return {
    profiles: Array.from(mockDb.profiles.values()),
    workspaces: Array.from(mockDb.workspaces.values()).flat(),
    threads: Array.from(mockDb.threads.values()),
    messages: Array.from(mockDb.messages.values()).flat(),
    chunks: Array.from(mockDb.documentChunks.values()).flat(),
  };
}
