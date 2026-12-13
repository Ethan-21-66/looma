import type { Database, Json, StudioJobRow } from '@/types/database';
import { validateProviderBaseUrlStrict } from '@/lib/security/url-guard';
import { isSupabaseMockMode } from '../env';
import { createAdminSupabaseClient } from '../supabase-admin';
import { mockDb, UUID_REGEX } from './shared';

const { studioJobs: mockStudioJobs } = mockDb;

const STUDIO_JOB_COLUMNS =
  'id, user_id, provider, mode, prompt, settings, status, progress, result_url, error_message, cost_usd, created_at, updated_at';
const STUDIO_JOB_COLUMNS_V2 =
  'id, user_id, provider, mode, prompt, settings, status, progress, result_url, storage_path, idempotency_key, is_favorite, error_message, cost_usd, created_at, updated_at';
const STUDIO_JOB_COLUMNS_V3 =
  'id, user_id, provider, mode, prompt, settings, status, progress, result_url, storage_path, idempotency_key, external_task_id, is_favorite, error_message, cost_usd, created_at, updated_at';

export async function createStudioJob(params: {
  id?: string;
  userId: string;
  provider?: string;
  mode: 't2i' | 'i2v' | 'i2i';
  prompt: string;
  settings?: Json;
  status?: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress?: number;
  resultUrl?: string | null;
  storagePath?: string | null;
  idempotencyKey?: string | null;
  externalTaskId?: string | null;
  isFavorite?: boolean;
  errorMessage?: string | null;
  costUsd?: number | null;
}): Promise<StudioJobRow> {
  const now = new Date().toISOString();
  const id = params.id ?? crypto.randomUUID();
  const settingsObj =
    params.settings && typeof params.settings === 'object' && !Array.isArray(params.settings)
      ? (params.settings as Record<string, unknown>)
      : null;
  const resolvedExternalTaskId =
    params.externalTaskId ??
    (typeof settingsObj?.externalTaskId === 'string'
      ? settingsObj.externalTaskId
      : null);

  const row: StudioJobRow = {
    id,
    user_id: params.userId,
    provider: params.provider ?? 'kling',
    mode: params.mode,
    prompt: params.prompt,
    settings: params.settings ?? {},
    status: params.status ?? 'queued',
    progress: params.progress ?? 0,
    result_url: params.resultUrl ?? null,
    storage_path: params.storagePath ?? null,
    idempotency_key: params.idempotencyKey ?? null,
    external_task_id: resolvedExternalTaskId,
    is_favorite: Boolean(params.isFavorite),
    error_message: params.errorMessage ?? null,
    cost_usd: params.costUsd ?? null,
    created_at: now,
    updated_at: now,
  };

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    mockStudioJobs.set(id, row);
    return row;
  }

  const primary = await admin
    .from('studio_jobs')
    .insert({
      id,
      user_id: params.userId,
      provider: row.provider,
      mode: row.mode,
      prompt: row.prompt,
      settings: row.settings,
      status: row.status,
      progress: row.progress,
      result_url: row.result_url,
      storage_path: row.storage_path,
      idempotency_key: row.idempotency_key,
      external_task_id: row.external_task_id,
      is_favorite: row.is_favorite,
      error_message: row.error_message,
      cost_usd: row.cost_usd,
    })
    .select(STUDIO_JOB_COLUMNS_V3)
    .single();
  let data: StudioJobRow | null = (primary.data as StudioJobRow | null) ?? null;
  let error = primary.error;

  if (error) {
    // Graceful pre-0014 / pre-0011 fallback
    const legacy = await admin
      .from('studio_jobs')
      .insert({
        id,
        user_id: params.userId,
        provider: row.provider,
        mode: row.mode,
        prompt: row.prompt,
        settings: row.settings,
        status: row.status,
        progress: row.progress,
        result_url: row.result_url,
        error_message: row.error_message,
        cost_usd: row.cost_usd,
      })
      .select(STUDIO_JOB_COLUMNS)
      .single();
    data = (legacy.data as StudioJobRow | null) ?? null;
    error = legacy.error;
  }

  if (error || !data) {
    throw new Error(`Failed to create studio job: ${error?.message ?? 'unknown'}`);
  }
  return data;
}

export async function findStudioJobByIdempotencyKey(
  userId: string,
  idempotencyKey: string
): Promise<StudioJobRow | null> {
  const key = idempotencyKey.trim();
  if (!key) return null;
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    for (const job of mockStudioJobs.values()) {
      const settingsObj =
        job.settings && typeof job.settings === 'object'
          ? (job.settings as Record<string, unknown>)
          : null;
      if (
        job.user_id === userId &&
        (job.idempotency_key === key || settingsObj?.idempotencyKey === key)
      ) {
        return job;
      }
    }
    return null;
  }

  try {
    const { data, error } = await admin
      .from('studio_jobs')
      .select(STUDIO_JOB_COLUMNS_V2)
      .eq('user_id', userId)
      .eq('idempotency_key', key)
      .maybeSingle();
    if (!error && data) return data;
    return null;
  } catch {
    return null;
  }
}

export async function findStudioJobByExternalTaskId(
  externalTaskId: string
): Promise<StudioJobRow | null> {
  const safeId = externalTaskId.trim();
  if (!safeId) return null;
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    for (const job of mockStudioJobs.values()) {
      const settings =
        job.settings && typeof job.settings === 'object'
          ? (job.settings as Record<string, unknown>)
          : null;
      if (
        job.id === safeId ||
        job.external_task_id === safeId ||
        settings?.externalTaskId === safeId
      ) {
        return job;
      }
    }
    return null;
  }

  try {
    // O(1) indexed lookup via external_task_id (migration 0014)
    const direct = await admin
      .from('studio_jobs')
      .select(STUDIO_JOB_COLUMNS_V3)
      .eq('external_task_id', safeId)
      .limit(1)
      .maybeSingle();
    if (!direct.error && direct.data) {
      return direct.data;
    }

    if (UUID_REGEX.test(safeId)) {
      const byId = await admin
        .from('studio_jobs')
        .select(STUDIO_JOB_COLUMNS_V2)
        .eq('id', safeId)
        .maybeSingle();
      if (!byId.error && byId.data) return byId.data;
    }

    // Fallback for pre-0014 rows where externalTaskId lived only inside JSONB settings
    const { data: recent } = await admin
      .from('studio_jobs')
      .select(STUDIO_JOB_COLUMNS_V2)
      .order('created_at', { ascending: false })
      .limit(100);
    for (const row of recent ?? []) {
      const settings =
        row.settings && typeof row.settings === 'object'
          ? (row.settings as Record<string, unknown>)
          : null;
      if (row.id === safeId || settings?.externalTaskId === safeId) {
        return row;
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function refreshStudioJobSignedUrl(
  admin: NonNullable<ReturnType<typeof createAdminSupabaseClient>>,
  job: StudioJobRow
): Promise<StudioJobRow> {
  if (!job.storage_path || job.status !== 'done') {
    return job;
  }
  try {
    const { data } = await admin.storage
      .from('workspace-uploads')
      .createSignedUrl(job.storage_path, 60 * 60 * 24 * 7);
    if (data?.signedUrl) {
      return { ...job, result_url: data.signedUrl };
    }
  } catch {
    // Keep stored result_url if signing fails transiently
  }
  return job;
}

export async function getStudioJobById(
  userId: string,
  jobId: string
): Promise<StudioJobRow | null> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    const job = mockStudioJobs.get(jobId);
    if (!job || job.user_id !== userId) return null;
    return job;
  }
  if (!UUID_REGEX.test(jobId)) {
    const job = mockStudioJobs.get(jobId);
    return job && job.user_id === userId ? job : null;
  }
  const primary = await admin
    .from('studio_jobs')
    .select(STUDIO_JOB_COLUMNS_V3)
    .eq('id', jobId)
    .eq('user_id', userId)
    .maybeSingle();
  const data = primary.error
    ? (
        await admin
          .from('studio_jobs')
          .select(STUDIO_JOB_COLUMNS)
          .eq('id', jobId)
          .eq('user_id', userId)
          .maybeSingle()
      ).data
    : primary.data;
  if (!data) return null;
  return refreshStudioJobSignedUrl(admin, data);
}

export async function listStudioJobs(
  userId: string,
  limit = 50
): Promise<StudioJobRow[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return Array.from(mockStudioJobs.values())
      .filter((j) => j.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, safeLimit);
  }
  const primary = await admin
    .from('studio_jobs')
    .select(STUDIO_JOB_COLUMNS_V3)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(safeLimit);
  const rows = primary.error
    ? (
        await admin
          .from('studio_jobs')
          .select(STUDIO_JOB_COLUMNS)
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(safeLimit)
      ).data ?? []
    : primary.data ?? [];
  return Promise.all(rows.map((row) => refreshStudioJobSignedUrl(admin, row)));
}

export async function updateStudioJob(params: {
  userId: string;
  jobId: string;
  status?: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress?: number;
  resultUrl?: string | null;
  storagePath?: string | null;
  isFavorite?: boolean;
  errorMessage?: string | null;
  costUsd?: number | null;
  settings?: Json;
}): Promise<StudioJobRow | null> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(params.jobId)) {
    const existing = mockStudioJobs.get(params.jobId);
    if (!existing || existing.user_id !== params.userId) return null;
    const updated: StudioJobRow = {
      ...existing,
      status: params.status ?? existing.status,
      progress: params.progress ?? existing.progress,
      result_url:
        params.resultUrl !== undefined ? params.resultUrl : existing.result_url,
      storage_path:
        params.storagePath !== undefined
          ? params.storagePath
          : existing.storage_path,
      is_favorite:
        params.isFavorite !== undefined
          ? params.isFavorite
          : existing.is_favorite,
      error_message:
        params.errorMessage !== undefined
          ? params.errorMessage
          : existing.error_message,
      cost_usd: params.costUsd !== undefined ? params.costUsd : existing.cost_usd,
      settings: params.settings !== undefined ? params.settings : existing.settings,
      updated_at: now,
    };
    mockStudioJobs.set(params.jobId, updated);
    return updated;
  }

  const patch: Database['public']['Tables']['studio_jobs']['Update'] = {
    updated_at: now,
  };
  if (params.status !== undefined) patch.status = params.status;
  if (params.progress !== undefined) patch.progress = params.progress;
  if (params.resultUrl !== undefined) patch.result_url = params.resultUrl;
  if (params.storagePath !== undefined) patch.storage_path = params.storagePath;
  if (params.isFavorite !== undefined) patch.is_favorite = params.isFavorite;
  if (params.errorMessage !== undefined) patch.error_message = params.errorMessage;
  if (params.costUsd !== undefined) patch.cost_usd = params.costUsd;
  if (params.settings !== undefined) patch.settings = params.settings;

  const primary = await admin
    .from('studio_jobs')
    .update(patch)
    .eq('id', params.jobId)
    .eq('user_id', params.userId)
    .select(STUDIO_JOB_COLUMNS_V2)
    .maybeSingle();
  let data: StudioJobRow | null = (primary.data as StudioJobRow | null) ?? null;
  let error = primary.error;

  if (error) {
    const legacyPatch = { ...patch };
    delete legacyPatch.storage_path;
    delete legacyPatch.is_favorite;
    const legacy = await admin
      .from('studio_jobs')
      .update(legacyPatch)
      .eq('id', params.jobId)
      .eq('user_id', params.userId)
      .select(STUDIO_JOB_COLUMNS)
      .maybeSingle();
    data = (legacy.data as StudioJobRow | null) ?? null;
    error = legacy.error;
  }

  if (error) {
    throw new Error(`Failed to update studio job: ${error.message}`);
  }
  return data ?? null;
}

export async function mirrorRemoteMediaToStorage(params: {
  userId: string;
  jobId: string;
  remoteUrl: string;
  mediaType: 'image' | 'video';
}): Promise<{ mirroredUrl: string | null; storagePath: string | null }> {
  const url = params.remoteUrl.trim();
  if (!url.startsWith('https://') && !url.startsWith('http://')) {
    return { mirroredUrl: null, storagePath: null };
  }

  const ssrf = await validateProviderBaseUrlStrict(url, { allowLocalDev: false });
  if (!ssrf.valid) {
    return { mirroredUrl: null, storagePath: null };
  }

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return { mirroredUrl: null, storagePath: null };
  }

  try {
    const res = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      return { mirroredUrl: null, storagePath: null };
    }
    const contentLength = Number(res.headers.get('content-length') ?? 0);
    if (contentLength > 50 * 1024 * 1024) {
      return { mirroredUrl: null, storagePath: null };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > 50 * 1024 * 1024) {
      return { mirroredUrl: null, storagePath: null };
    }

    const contentType =
      res.headers.get('content-type') ||
      (params.mediaType === 'video' ? 'video/mp4' : 'image/png');
    const ext = params.mediaType === 'video' ? 'mp4' : 'png';
    const safeUserSeg = params.userId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const storagePath = `${safeUserSeg}/studio/${params.jobId}.${ext}`;

    const { error: uploadErr } = await admin.storage
      .from('workspace-uploads')
      .upload(storagePath, bytes, {
        contentType,
        upsert: true,
      });
    if (uploadErr) {
      return { mirroredUrl: null, storagePath: null };
    }

    const { data: signed } = await admin.storage
      .from('workspace-uploads')
      .createSignedUrl(storagePath, 60 * 60 * 24 * 7);

    return {
      mirroredUrl: signed?.signedUrl ?? null,
      storagePath,
    };
  } catch {
    return { mirroredUrl: null, storagePath: null };
  }
}

export async function reapStuckStudioJobs(
  staleMinutes = 30
): Promise<number> {
  const cutoffIso = new Date(
    Date.now() - Math.max(5, staleMinutes) * 60_000
  ).toISOString();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    let reaped = 0;
    for (const [id, job] of mockStudioJobs.entries()) {
      if (
        (job.status === 'queued' || job.status === 'running') &&
        job.updated_at < cutoffIso
      ) {
        mockStudioJobs.set(id, {
          ...job,
          status: 'failed',
          error_message:
            job.error_message ||
            `Timed out waiting for media generation after ${staleMinutes} minutes.`,
          updated_at: new Date().toISOString(),
        });
        reaped += 1;
      }
    }
    return reaped;
  }

  const { data } = await admin
    .from('studio_jobs')
    .update({
      status: 'failed',
      error_message: `Timed out waiting for media generation after ${staleMinutes} minutes.`,
      updated_at: new Date().toISOString(),
    })
    .in('status', ['queued', 'running'])
    .lt('updated_at', cutoffIso)
    .select('id');

  return data?.length ?? 0;
}
