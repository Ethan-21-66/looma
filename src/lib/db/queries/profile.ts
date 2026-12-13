import type { RoutingPolicy, WorkspaceItem } from '@/types/ai';
import type { ProfileRow, WorkspaceRow } from '@/types/database';
import {
  DEFAULT_MODEL_ID,
  DEFAULT_ORCHESTRATOR_MODEL_ID,
  normalizeModelId,
} from '@/lib/ai/registry';
import {
  bootstrapCache,
  invalidateCustomProviderCaches,
  invalidateProfilePrefsCache,
  invalidateUserApiKeyCache,
  invalidateUserBootstrapCache,
  type ProfilePreferences,
  profilePrefsCache,
} from '@/lib/server/runtime-cache';
import { isSupabaseMockMode } from '../env';
import { createAdminSupabaseClient } from '../supabase-admin';
import {
  type ClerkUserSyncInput,
  type HealthCheckResult,
  mockDb,
  toWorkspaceItem,
  WORKSPACE_COLUMNS,
} from './shared';

const {
  profiles: mockProfiles,
  workspaces: mockWorkspaces,
  threads: mockThreads,
  messages: mockMessages,
  storageFiles: mockStorageFiles,
  documentChunks: mockDocumentChunks,
  arenaEvals: mockArenaEvals,
  routingLogRows: mockRoutingLogRows,
  usageLedgerRows: mockUsageLedgerRows,
  studioJobs: mockStudioJobs,
  promptPresets: mockPromptPresets,
  artifacts: mockArtifacts,
  artifactVersions: mockArtifactVersions,
  inFlightBootstraps,
} = mockDb;

export async function upsertProfileAndDefaultWorkspace(
  input: ClerkUserSyncInput,
  options: { ensureDefaultWorkspace: boolean }
): Promise<void> {
  invalidateUserBootstrapCache(input.id);
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const now = new Date().toISOString();
    const existing = mockProfiles.get(input.id);
    mockProfiles.set(input.id, {
      id: input.id,
      email: input.email,
      full_name: input.fullName,
      avatar_url: input.avatarUrl,
      onboarding_completed: existing?.onboarding_completed ?? false,
      default_model: existing?.default_model ?? DEFAULT_MODEL_ID,
      orchestrator_model:
        existing?.orchestrator_model ?? DEFAULT_ORCHESTRATOR_MODEL_ID,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    });

    if (options.ensureDefaultWorkspace) {
      const existingWorkspaces = mockWorkspaces.get(input.id) ?? [];
      if (existingWorkspaces.length === 0) {
        mockWorkspaces.set(input.id, [
          {
            id: `ws-${input.id}-general`,
            user_id: input.id,
            name: 'General',
            icon: 'folder',
            color: '#E04422',
            system_prompt: null,
            sort_order: 0,
            created_at: now,
            updated_at: now,
          },
        ]);
      }
    }
    return;
  }

  const { error: profileError } = await admin.from('profiles').upsert(
    {
      id: input.id,
      email: input.email,
      full_name: input.fullName,
      avatar_url: input.avatarUrl,
    },
    { onConflict: 'id' }
  );

  if (profileError) {
    throw new Error(`Failed to upsert profile: ${profileError.message}`);
  }

  if (options.ensureDefaultWorkspace) {
    const { data: existingWorkspaces, error: wsCheckError } = await admin
      .from('workspaces')
      .select('id')
      .eq('user_id', input.id)
      .limit(1);

    if (wsCheckError) {
      throw new Error(`Failed to check workspaces: ${wsCheckError.message}`);
    }

    if (!existingWorkspaces || existingWorkspaces.length === 0) {
      const { error: wsInsertError } = await admin.from('workspaces').insert({
        user_id: input.id,
        name: 'General',
        icon: 'folder',
        color: '#E04422',
        sort_order: 0,
      });

      if (wsInsertError) {
        throw new Error(
          `Failed to create default workspace: ${wsInsertError.message}`
        );
      }
    }
  }
}

export async function deleteProfileById(userId: string): Promise<void> {
  invalidateUserBootstrapCache(userId);
  invalidateProfilePrefsCache(userId);
  invalidateUserApiKeyCache(userId);
  invalidateCustomProviderCaches(userId);
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    mockProfiles.delete(userId);
    mockWorkspaces.delete(userId);
    return;
  }

  const { error } = await admin.from('profiles').delete().eq('id', userId);
  if (error) {
    throw new Error(`Failed to delete profile: ${error.message}`);
  }
}

export async function checkSupabaseHealth(): Promise<HealthCheckResult> {
  const timestamp = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    return {
      ok: true,
      status: 'healthy',
      database: 'mocked',
      mode: 'local-fallback',
      message: 'Running with local mocked Supabase fallback.',
      timestamp,
    };
  }

  try {
    const { error } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true });

    if (error) {
      return {
        ok: false,
        status: 'degraded',
        database: 'error',
        mode: 'live',
        message: error.message,
        timestamp,
      };
    }

    return {
      ok: true,
      status: 'healthy',
      database: 'connected',
      mode: 'live',
      message: 'Supabase connection verified.',
      timestamp,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'degraded',
      database: 'error',
      mode: 'live',
      message: err instanceof Error ? err.message : 'Unknown database error',
      timestamp,
    };
  }
}

const DEFAULT_WORKSPACE_SEEDS: Array<{
  slug: string;
  name: string;
  icon: string;
  color: string;
  systemPrompt: string;
  sortOrder: number;
}> = [
  {
    slug: 'general',
    name: 'General',
    icon: 'folder',
    color: '#E04422',
    systemPrompt: 'Provide clear, well-structured, concise answers.',
    sortOrder: 0,
  },
  {
    slug: 'engineering',
    name: 'Engineering',
    icon: 'code',
    color: '#10B981',
    systemPrompt:
      'Focus on clean architecture, type-safe production code, edge cases, and verifiable commands.',
    sortOrder: 1,
  },
  {
    slug: 'research',
    name: 'Research',
    icon: 'compass',
    color: '#F59E0B',
    systemPrompt:
      'Prioritize verified facts, compare tradeoffs objectively, and cite sources clearly.',
    sortOrder: 2,
  },
];

export async function ensureUserBootstrap(
  userId: string,
  email?: string | null
): Promise<WorkspaceItem[]> {
  const cachedWorkspaces = bootstrapCache.get(userId);
  if (cachedWorkspaces) {
    return cachedWorkspaces;
  }

  const inflight = inFlightBootstraps.get(userId);
  if (inflight) {
    return inflight;
  }

  const task = runUserBootstrap(userId, email).finally(() => {
    inFlightBootstraps.delete(userId);
  });
  inFlightBootstraps.set(userId, task);
  return task;
}

async function runUserBootstrap(
  userId: string,
  email?: string | null
): Promise<WorkspaceItem[]> {
  const safeEmail = email || `${userId}@local.looma.dev`;
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    if (!mockProfiles.has(userId)) {
      mockProfiles.set(userId, {
        id: userId,
        email: safeEmail,
        full_name: null,
        avatar_url: null,
        onboarding_completed: false,
        default_model: DEFAULT_MODEL_ID,
        orchestrator_model: DEFAULT_ORCHESTRATOR_MODEL_ID,
        created_at: now,
        updated_at: now,
      });
    }
    const existingWs = mockWorkspaces.get(userId) ?? [];
    if (existingWs.length === 0) {
      const seeded: WorkspaceRow[] = DEFAULT_WORKSPACE_SEEDS.map((seed) => ({
        id: `ws-${seed.slug}`,
        user_id: userId,
        name: seed.name,
        icon: seed.icon,
        color: seed.color,
        system_prompt: seed.systemPrompt,
        sort_order: seed.sortOrder,
        created_at: now,
        updated_at: now,
      }));
      mockWorkspaces.set(userId, seeded);
      const items = seeded.map(toWorkspaceItem);
      bootstrapCache.set(userId, items);
      return items;
    }
    const items = existingWs.map(toWorkspaceItem);
    bootstrapCache.set(userId, items);
    return items;
  }

  try {
    // Prefer single-roundtrip atomic bootstrap RPC when 0008 migration is active
    const { data: rpcPayload, error: rpcError } = await admin.rpc(
      'get_workspace_bootstrap',
      {
        p_user_id: userId,
        p_email: safeEmail,
        p_thread_limit: 40,
      }
    );

    if (
      !rpcError &&
      rpcPayload &&
      typeof rpcPayload === 'object' &&
      !Array.isArray(rpcPayload) &&
      Array.isArray((rpcPayload as { workspaces?: unknown }).workspaces)
    ) {
      const rawWs = (rpcPayload as { workspaces: Array<Record<string, unknown>> }).workspaces;
      const items: WorkspaceItem[] = rawWs.map((w) => ({
        id: String(w.id),
        name: String(w.name ?? 'General'),
        icon: String(w.icon ?? 'folder'),
        color: String(w.color ?? '#E04422'),
        systemPrompt:
          typeof w.systemPrompt === 'string' ? w.systemPrompt : null,
        sortOrder: Number(w.sortOrder ?? 0),
      }));
      if (items.length > 0) {
        bootstrapCache.set(userId, items);
        return items;
      }
    }

    const [, { data: existingWs }] = await Promise.all([
      admin.from('profiles').upsert(
        {
          id: userId,
          email: safeEmail,
        },
        { onConflict: 'id', ignoreDuplicates: true }
      ),
      admin
        .from('workspaces')
        .select(WORKSPACE_COLUMNS)
        .eq('user_id', userId)
        .order('sort_order', { ascending: true }),
    ]);

    if (existingWs && existingWs.length > 0) {
      const items = existingWs.map(toWorkspaceItem);
      bootstrapCache.set(userId, items);
      return items;
    }

    const { data: inserted } = await admin
      .from('workspaces')
      .insert(
        DEFAULT_WORKSPACE_SEEDS.map((seed) => ({
          user_id: userId,
          name: seed.name,
          icon: seed.icon,
          color: seed.color,
          system_prompt: seed.systemPrompt,
          sort_order: seed.sortOrder,
        }))
      )
      .select(WORKSPACE_COLUMNS);

    const items = (inserted ?? []).map(toWorkspaceItem);
    if (items.length > 0) {
      bootstrapCache.set(userId, items);
    }
    return items;
  } catch (err) {
    console.warn('ensureUserBootstrap soft-failed:', err);
    return DEFAULT_WORKSPACE_SEEDS.map((seed) => ({
      id: `ws-${seed.slug}`,
      name: seed.name,
      icon: seed.icon,
      color: seed.color,
      systemPrompt: seed.systemPrompt,
      sortOrder: seed.sortOrder,
    }));
  }
}

function normalizeRoutingPolicyValue(value: unknown): RoutingPolicy {
  return value === 'fastest' ||
    value === 'cheapest' ||
    value === 'privacy_first'
    ? value
    : 'best_quality';
}

function normalizeBudgetCapValue(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Number(value.toFixed(2));
}

function buildDefaultProfilePreferences(overrides?: {
  defaultModel?: string | null;
  orchestratorModel?: string | null;
  privacyMode?: boolean | null;
  routingPolicy?: unknown;
  budgetCapUsd?: number | null;
  dailyBudgetCapUsd?: number | null;
  onboardingCompleted?: boolean | null;
  ambientMotion?: boolean | null;
  reducedMotionOverride?: boolean | null;
  themePreference?: unknown;
}): ProfilePreferences {
  const theme =
    overrides?.themePreference === 'light' || overrides?.themePreference === 'dark'
      ? overrides.themePreference
      : null;
  return {
    defaultModel: normalizeModelId(
      overrides?.defaultModel ?? DEFAULT_MODEL_ID
    ),
    orchestratorModel: normalizeModelId(
      overrides?.orchestratorModel ?? DEFAULT_ORCHESTRATOR_MODEL_ID
    ),
    privacyMode: Boolean(overrides?.privacyMode),
    routingPolicy: normalizeRoutingPolicyValue(overrides?.routingPolicy),
    budgetCapUsd: normalizeBudgetCapValue(
      overrides?.budgetCapUsd != null ? Number(overrides.budgetCapUsd) : null
    ),
    dailyBudgetCapUsd: normalizeBudgetCapValue(
      overrides?.dailyBudgetCapUsd != null
        ? Number(overrides.dailyBudgetCapUsd)
        : null
    ),
    onboardingCompleted: Boolean(overrides?.onboardingCompleted),
    ambientMotion: overrides?.ambientMotion !== false,
    reducedMotionOverride: Boolean(overrides?.reducedMotionOverride),
    themePreference: theme,
  };
}

export async function getUserProfilePreferences(
  userId: string,
  options?: { bypassCache?: boolean }
): Promise<ProfilePreferences> {
  if (!options?.bypassCache) {
    const cached = profilePrefsCache.get(userId);
    if (cached) {
      return cached;
    }
  }

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const profile = mockProfiles.get(userId);
    const prefs = buildDefaultProfilePreferences({
      defaultModel: profile?.default_model,
      orchestratorModel: profile?.orchestrator_model,
      privacyMode: profile?.privacy_mode,
      routingPolicy: profile?.routing_policy,
      budgetCapUsd: profile?.budget_cap_usd ?? null,
      dailyBudgetCapUsd: profile?.daily_budget_cap_usd ?? null,
      onboardingCompleted: profile?.onboarding_completed,
      ambientMotion: profile?.ambient_motion,
      reducedMotionOverride: profile?.reduced_motion_override,
      themePreference: profile?.theme_preference ?? null,
    });
    if (!options?.bypassCache) {
      profilePrefsCache.set(userId, prefs);
    }
    return prefs;
  }

  try {
    const primary = await admin
      .from('profiles')
      .select(
        'default_model, orchestrator_model, privacy_mode, routing_policy, budget_cap_usd, daily_budget_cap_usd, onboarding_completed, ambient_motion, reduced_motion_override, theme_preference'
      )
      .eq('id', userId)
      .maybeSingle();

    let rowData: Partial<ProfileRow> | null =
      (primary.data as Partial<ProfileRow> | null) ?? null;

    if (primary.error) {
      // Fallback gracefully if remote DB is pre-0010 / pre-0012 migration
      const legacy = await admin
        .from('profiles')
        .select('default_model, orchestrator_model, onboarding_completed')
        .eq('id', userId)
        .maybeSingle();
      if (legacy.error) {
        return buildDefaultProfilePreferences();
      }
      rowData = legacy.data
        ? {
            ...legacy.data,
            privacy_mode: false,
            routing_policy: 'best_quality',
            budget_cap_usd: null,
            daily_budget_cap_usd: null,
            ambient_motion: true,
            reduced_motion_override: false,
            theme_preference: null,
          }
        : null;
    }

    const prefs = buildDefaultProfilePreferences({
      defaultModel: rowData?.default_model,
      orchestratorModel: rowData?.orchestrator_model,
      privacyMode: rowData?.privacy_mode,
      routingPolicy: rowData?.routing_policy,
      budgetCapUsd:
        rowData?.budget_cap_usd != null ? Number(rowData.budget_cap_usd) : null,
      dailyBudgetCapUsd:
        rowData?.daily_budget_cap_usd != null
          ? Number(rowData.daily_budget_cap_usd)
          : null,
      onboardingCompleted: rowData?.onboarding_completed,
      ambientMotion: rowData?.ambient_motion,
      reducedMotionOverride: rowData?.reduced_motion_override,
      themePreference: rowData?.theme_preference ?? null,
    });
    if (!options?.bypassCache) {
      profilePrefsCache.set(userId, prefs);
    }
    return prefs;
  } catch {
    return buildDefaultProfilePreferences();
  }
}

export async function updateUserProfilePreferences(params: {
  userId: string;
  defaultModel?: string;
  orchestratorModel?: string;
  privacyMode?: boolean;
  routingPolicy?: RoutingPolicy;
  budgetCapUsd?: number | null;
  dailyBudgetCapUsd?: number | null;
  onboardingCompleted?: boolean;
  ambientMotion?: boolean;
  reducedMotionOverride?: boolean;
  themePreference?: 'dark' | 'light' | null;
}): Promise<ProfilePreferences> {
  const [current] = await Promise.all([
    getUserProfilePreferences(params.userId, { bypassCache: true }),
    ensureUserBootstrap(params.userId),
  ]);
  const nextDefaultModel = params.defaultModel
    ? normalizeModelId(params.defaultModel.trim())
    : current.defaultModel;
  const nextOrchestratorModel = params.orchestratorModel
    ? normalizeModelId(params.orchestratorModel.trim())
    : current.orchestratorModel;
  const nextPrivacyMode =
    typeof params.privacyMode === 'boolean'
      ? params.privacyMode
      : current.privacyMode;
  const nextRoutingPolicy =
    params.routingPolicy !== undefined
      ? normalizeRoutingPolicyValue(params.routingPolicy)
      : current.routingPolicy;
  const nextBudgetCapUsd =
    params.budgetCapUsd !== undefined
      ? normalizeBudgetCapValue(params.budgetCapUsd)
      : current.budgetCapUsd;
  const nextDailyBudgetCapUsd =
    params.dailyBudgetCapUsd !== undefined
      ? normalizeBudgetCapValue(params.dailyBudgetCapUsd)
      : current.dailyBudgetCapUsd;
  const nextOnboardingCompleted =
    typeof params.onboardingCompleted === 'boolean'
      ? params.onboardingCompleted
      : Boolean(current.onboardingCompleted);
  const nextAmbientMotion =
    typeof params.ambientMotion === 'boolean'
      ? params.ambientMotion
      : current.ambientMotion !== false;
  const nextReducedMotionOverride =
    typeof params.reducedMotionOverride === 'boolean'
      ? params.reducedMotionOverride
      : Boolean(current.reducedMotionOverride);
  const nextThemePreference =
    params.themePreference !== undefined
      ? params.themePreference
      : current.themePreference ?? null;

  const updated: ProfilePreferences = {
    defaultModel: nextDefaultModel,
    orchestratorModel: nextOrchestratorModel,
    privacyMode: nextPrivacyMode,
    routingPolicy: nextRoutingPolicy,
    budgetCapUsd: nextBudgetCapUsd,
    dailyBudgetCapUsd: nextDailyBudgetCapUsd,
    onboardingCompleted: nextOnboardingCompleted,
    ambientMotion: nextAmbientMotion,
    reducedMotionOverride: nextReducedMotionOverride,
    themePreference: nextThemePreference,
  };

  const admin = createAdminSupabaseClient();
  const now = new Date().toISOString();

  if (!admin || isSupabaseMockMode()) {
    const existing = mockProfiles.get(params.userId);
    if (existing) {
      mockProfiles.set(params.userId, {
        ...existing,
        default_model: nextDefaultModel,
        orchestrator_model: nextOrchestratorModel,
        privacy_mode: nextPrivacyMode,
        routing_policy: nextRoutingPolicy,
        budget_cap_usd: nextBudgetCapUsd,
        daily_budget_cap_usd: nextDailyBudgetCapUsd,
        onboarding_completed: nextOnboardingCompleted,
        ambient_motion: nextAmbientMotion,
        reduced_motion_override: nextReducedMotionOverride,
        theme_preference: nextThemePreference,
        updated_at: now,
      });
    }
    profilePrefsCache.set(params.userId, updated);
    return updated;
  }

  let { error } = await admin
    .from('profiles')
    .update({
      default_model: nextDefaultModel,
      orchestrator_model: nextOrchestratorModel,
      privacy_mode: nextPrivacyMode,
      routing_policy: nextRoutingPolicy,
      budget_cap_usd: nextBudgetCapUsd,
      daily_budget_cap_usd: nextDailyBudgetCapUsd,
      onboarding_completed: nextOnboardingCompleted,
      ambient_motion: nextAmbientMotion,
      reduced_motion_override: nextReducedMotionOverride,
      theme_preference: nextThemePreference,
    })
    .eq('id', params.userId);

  if (error) {
    // Retry core fields cleanly if remote DB is pre-0010 / pre-0012 migration
    const legacy = await admin
      .from('profiles')
      .update({
        default_model: nextDefaultModel,
        orchestrator_model: nextOrchestratorModel,
        onboarding_completed: nextOnboardingCompleted,
      })
      .eq('id', params.userId);
    error = legacy.error;
  }

  invalidateProfilePrefsCache(params.userId);
  if (error) {
    throw new Error(`Failed to update profile preferences: ${error.message}`);
  }

  profilePrefsCache.set(params.userId, updated);
  return updated;
}

export async function deleteAllUserWorkspaceData(userId: string): Promise<void> {
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const userThreadIds = new Set<string>();
    for (const [id, thread] of mockThreads.entries()) {
      if (thread.user_id === userId) {
        userThreadIds.add(id);
        mockThreads.delete(id);
      }
    }
    for (const threadId of userThreadIds) {
      mockMessages.delete(threadId);
      mockDocumentChunks.delete(threadId);
    }
    for (const [jobId, job] of mockStudioJobs.entries()) {
      if (job.user_id === userId) {
        mockStudioJobs.delete(jobId);
      }
    }
    mockWorkspaces.delete(userId);
    mockArenaEvals.delete(userId);
    mockRoutingLogRows.delete(userId);
    mockUsageLedgerRows.delete(userId);
    mockPromptPresets.delete(userId);
    for (const [aid, art] of mockArtifacts.entries()) {
      if (art.user_id === userId) {
        mockArtifacts.delete(aid);
        mockArtifactVersions.delete(aid);
      }
    }
    invalidateUserBootstrapCache(userId);
    invalidateProfilePrefsCache(userId);
    invalidateUserApiKeyCache(userId);
    invalidateCustomProviderCaches(userId);
    const safeUserSeg = userId.replace(/[^a-zA-Z0-9_-]/g, '_');
    for (const path of mockStorageFiles.keys()) {
      if (path.startsWith(`${safeUserSeg}/`)) {
        mockStorageFiles.delete(path);
      }
    }
    return;
  }

  const safeUserSeg = userId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const purgeUserStorage = async () => {
    try {
      const { data: topEntries } = await admin.storage
        .from('workspace-uploads')
        .list(safeUserSeg, { limit: 100 });
      if (!topEntries || topEntries.length === 0) return;
      const pathsToRemove: string[] = [];
      for (const entry of topEntries) {
        if (!entry.id) {
          // Folder (threadId or studio/)
          const { data: children } = await admin.storage
            .from('workspace-uploads')
            .list(`${safeUserSeg}/${entry.name}`, { limit: 200 });
          for (const child of children ?? []) {
            if (child.name) {
              pathsToRemove.push(`${safeUserSeg}/${entry.name}/${child.name}`);
            }
          }
        } else if (entry.name) {
          pathsToRemove.push(`${safeUserSeg}/${entry.name}`);
        }
      }
      if (pathsToRemove.length > 0) {
        await admin.storage.from('workspace-uploads').remove(pathsToRemove);
      }
    } catch {
      // Best-effort storage purge
    }
  };

  await Promise.all([
    admin.from('messages').delete().eq('user_id', userId),
    admin.from('document_chunks').delete().eq('user_id', userId),
    admin.from('artifact_versions').delete().eq('user_id', userId),
    admin.from('artifacts').delete().eq('user_id', userId),
    admin.from('studio_jobs').delete().eq('user_id', userId),
    admin.from('arena_evals').delete().eq('user_id', userId),
    admin.from('routing_logs').delete().eq('user_id', userId),
    admin.from('usage_ledger').delete().eq('user_id', userId),
    admin.from('prompt_presets').delete().eq('user_id', userId),
    purgeUserStorage(),
  ]);
  await Promise.all([
    admin.from('threads').delete().eq('user_id', userId),
    admin.from('workspaces').delete().eq('user_id', userId),
  ]);

  invalidateUserBootstrapCache(userId);
  invalidateProfilePrefsCache(userId);
  invalidateUserApiKeyCache(userId);
  invalidateCustomProviderCaches(userId);
}
