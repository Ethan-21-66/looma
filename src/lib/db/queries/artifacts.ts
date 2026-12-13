import type { ArtifactFileEntry, UnifiedArtifact } from '@/types/ai';
import type {
  ArtifactRow,
  ArtifactType,
  ArtifactVersionRow,
  Json,
  PromptPresetRow,
} from '@/types/database';
import { isSupabaseMockMode } from '../env';
import { createAdminSupabaseClient } from '../supabase-admin';
import { mockDb, UUID_REGEX } from './shared';

const {
  promptPresets: mockPromptPresets,
  artifacts: mockArtifacts,
  artifactVersions: mockArtifactVersions,
} = mockDb;

const ARTIFACT_COLUMNS =
  'id, thread_id, user_id, title, artifact_type, language, current_version, google_doc_url, created_at, updated_at';
const ARTIFACT_COLUMNS_V2 =
  'id, thread_id, user_id, title, artifact_type, language, current_version, google_doc_url, files, active_file_path, share_token, created_at, updated_at';
const ARTIFACT_VERSION_COLUMNS =
  'id, artifact_id, user_id, version_number, content, media_url, prompt_note, created_at';

const PROMPT_PRESET_COLUMNS =
  'id, user_id, slash_command, title, prompt_template, preferred_model, mode, variables, sort_order, created_at';

export async function listPromptPresets(
  userId: string
): Promise<PromptPresetRow[]> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return [...(mockPromptPresets.get(userId) ?? [])].sort(
      (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
    );
  }
  const { data } = await admin
    .from('prompt_presets')
    .select(PROMPT_PRESET_COLUMNS)
    .eq('user_id', userId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(100);
  return data ?? [];
}

export async function upsertPromptPreset(params: {
  id?: string;
  userId: string;
  title: string;
  command: string;
  prompt: string;
  mode?: 'chat' | 'compare';
  preferredModel?: string | null;
  sortOrder?: number;
}): Promise<PromptPresetRow> {
  const now = new Date().toISOString();
  const slashCommand = params.command.startsWith('/')
    ? params.command.trim()
    : `/${params.command.trim()}`;
  const id = params.id ?? crypto.randomUUID();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    const existingList = mockPromptPresets.get(params.userId) ?? [];
    const existingIdx = existingList.findIndex((p) => p.id === id);
    const row: PromptPresetRow = {
      id,
      user_id: params.userId,
      slash_command: slashCommand,
      title: params.title.trim(),
      prompt_template: params.prompt,
      preferred_model: params.preferredModel ?? null,
      mode: params.mode ?? 'chat',
      variables: [],
      sort_order: params.sortOrder ?? existingList.length,
      created_at:
        existingIdx >= 0 ? existingList[existingIdx].created_at : now,
    };
    const next =
      existingIdx >= 0
        ? existingList.map((p, idx) => (idx === existingIdx ? row : p))
        : [...existingList, row];
    mockPromptPresets.set(params.userId, next);
    return row;
  }

  if (params.id && UUID_REGEX.test(params.id)) {
    const { data: updated, error } = await admin
      .from('prompt_presets')
      .update({
        title: params.title.trim(),
        slash_command: slashCommand,
        prompt_template: params.prompt,
        mode: params.mode ?? 'chat',
        preferred_model: params.preferredModel ?? null,
        ...(typeof params.sortOrder === 'number'
          ? { sort_order: params.sortOrder }
          : {}),
      })
      .eq('id', params.id)
      .eq('user_id', params.userId)
      .select(PROMPT_PRESET_COLUMNS)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to update preset: ${error.message}`);
    }
    if (updated) return updated;
  }

  const { data: inserted, error: insertError } = await admin
    .from('prompt_presets')
    .insert({
      user_id: params.userId,
      title: params.title.trim(),
      slash_command: slashCommand,
      prompt_template: params.prompt,
      mode: params.mode ?? 'chat',
      preferred_model: params.preferredModel ?? null,
      sort_order: params.sortOrder ?? 0,
    })
    .select(PROMPT_PRESET_COLUMNS)
    .single();

  if (insertError || !inserted) {
    throw new Error(
      `Failed to save preset: ${insertError?.message ?? 'unknown'}`
    );
  }
  return inserted;
}

export async function deletePromptPreset(
  userId: string,
  presetId: string
): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(presetId)) {
    const existing = mockPromptPresets.get(userId) ?? [];
    mockPromptPresets.set(
      userId,
      existing.filter((p) => p.id !== presetId)
    );
    return;
  }
  const { error } = await admin
    .from('prompt_presets')
    .delete()
    .eq('id', presetId)
    .eq('user_id', userId);
  if (error) {
    throw new Error(`Failed to delete preset: ${error.message}`);
  }
}

function hydrateUnifiedArtifact(
  row: ArtifactRow,
  versions: ArtifactVersionRow[]
): UnifiedArtifact {
  const sortedVersions = [...versions].sort(
    (a, b) => a.version_number - b.version_number
  );
  const latest =
    sortedVersions.find((v) => v.version_number === row.current_version) ??
    sortedVersions[sortedVersions.length - 1];
  const parsedFiles = Array.isArray(row.files)
    ? (row.files as unknown as ArtifactFileEntry[])
    : undefined;

  return {
    id: row.id,
    threadId: row.thread_id,
    title: row.title,
    artifactType: row.artifact_type,
    language: row.language,
    currentVersion: row.current_version,
    selectedVersion: row.current_version,
    content: latest?.content ?? null,
    mediaUrl: latest?.media_url ?? null,
    googleDocUrl: row.google_doc_url,
    shareToken: row.share_token ?? null,
    versions: sortedVersions.map((v) => ({
      versionNumber: v.version_number,
      content: v.content,
      mediaUrl: v.media_url,
      promptNote: v.prompt_note,
      createdAt: v.created_at,
    })),
    files: parsedFiles && parsedFiles.length > 0 ? parsedFiles : undefined,
    activeFilePath: row.active_file_path ?? parsedFiles?.[0]?.path,
    updatedAt: row.updated_at,
  };
}

export async function listThreadArtifacts(
  threadId: string,
  userId: string
): Promise<UnifiedArtifact[]> {
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(threadId)) {
    const rows = Array.from(mockArtifacts.values())
      .filter((a) => a.thread_id === threadId && a.user_id === userId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return rows.map((row) =>
      hydrateUnifiedArtifact(row, mockArtifactVersions.get(row.id) ?? [])
    );
  }

  const primary = await admin
    .from('artifacts')
    .select(ARTIFACT_COLUMNS_V2)
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(50);
  let artRows: ArtifactRow[] | null = (primary.data as ArtifactRow[] | null) ?? null;

  if (primary.error) {
    const legacy = await admin
      .from('artifacts')
      .select(ARTIFACT_COLUMNS)
      .eq('thread_id', threadId)
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(50);
    if (legacy.error || !legacy.data) return [];
    artRows = legacy.data as ArtifactRow[];
  }

  if (!artRows || artRows.length === 0) return [];
  const artIds = artRows.map((r) => r.id);
  const { data: versionRows } = await admin
    .from('artifact_versions')
    .select(ARTIFACT_VERSION_COLUMNS)
    .in('artifact_id', artIds)
    .eq('user_id', userId)
    .order('version_number', { ascending: true });

  const versionsByArtifact = new Map<string, ArtifactVersionRow[]>();
  for (const v of versionRows ?? []) {
    const list = versionsByArtifact.get(v.artifact_id) ?? [];
    list.push(v);
    versionsByArtifact.set(v.artifact_id, list);
  }

  return artRows.map((row) =>
    hydrateUnifiedArtifact(row, versionsByArtifact.get(row.id) ?? [])
  );
}

export async function upsertArtifactWithVersion(params: {
  id?: string;
  threadId: string;
  userId: string;
  title: string;
  artifactType: ArtifactType;
  language?: string | null;
  content?: string | null;
  mediaUrl?: string | null;
  promptNote?: string | null;
  versionNumber?: number;
  files?: ArtifactFileEntry[];
  activeFilePath?: string | null;
}): Promise<UnifiedArtifact> {
  const now = new Date().toISOString();
  const artifactId = params.id?.trim() || crypto.randomUUID();
  const admin = createAdminSupabaseClient();

  if (
    !admin ||
    isSupabaseMockMode() ||
    !UUID_REGEX.test(artifactId) ||
    !UUID_REGEX.test(params.threadId)
  ) {
    const existing = mockArtifacts.get(artifactId);
    const prevVersions = mockArtifactVersions.get(artifactId) ?? [];
    const nextVersion =
      params.versionNumber ??
      (existing ? existing.current_version + 1 : 1);

    const row: ArtifactRow = {
      id: artifactId,
      thread_id: params.threadId,
      user_id: params.userId,
      title: params.title,
      artifact_type: params.artifactType,
      language: params.language ?? null,
      current_version: nextVersion,
      google_doc_url: existing?.google_doc_url ?? null,
      files: (params.files ?? existing?.files ?? []) as unknown as Json,
      active_file_path:
        params.activeFilePath ?? existing?.active_file_path ?? null,
      share_token: existing?.share_token ?? null,
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };
    mockArtifacts.set(artifactId, row);

    const verRow: ArtifactVersionRow = {
      id: crypto.randomUUID(),
      artifact_id: artifactId,
      user_id: params.userId,
      version_number: nextVersion,
      content: params.content ?? null,
      media_url: params.mediaUrl ?? null,
      prompt_note: params.promptNote ?? `Revision v${nextVersion}`,
      created_at: now,
    };
    const nextVersions = [
      ...prevVersions.filter((v) => v.version_number !== nextVersion),
      verRow,
    ];
    mockArtifactVersions.set(artifactId, nextVersions);
    return hydrateUnifiedArtifact(row, nextVersions);
  }

  const { data: existingRow } = await admin
    .from('artifacts')
    .select(ARTIFACT_COLUMNS)
    .eq('id', artifactId)
    .eq('user_id', params.userId)
    .maybeSingle();

  const nextVersion =
    params.versionNumber ??
    (existingRow ? existingRow.current_version + 1 : 1);

  const primary = await admin
    .from('artifacts')
    .upsert(
      {
        id: artifactId,
        thread_id: params.threadId,
        user_id: params.userId,
        title: params.title,
        artifact_type: params.artifactType,
        language: params.language ?? null,
        current_version: nextVersion,
        files: (params.files ?? []) as unknown as Json,
        active_file_path: params.activeFilePath ?? null,
      },
      { onConflict: 'id' }
    )
    .select(ARTIFACT_COLUMNS_V2)
    .single();
  let savedRow: ArtifactRow | null = (primary.data as ArtifactRow | null) ?? null;
  let artErr = primary.error;

  if (artErr) {
    const legacy = await admin
      .from('artifacts')
      .upsert(
        {
          id: artifactId,
          thread_id: params.threadId,
          user_id: params.userId,
          title: params.title,
          artifact_type: params.artifactType,
          language: params.language ?? null,
          current_version: nextVersion,
        },
        { onConflict: 'id' }
      )
      .select(ARTIFACT_COLUMNS)
      .single();
    savedRow = (legacy.data as ArtifactRow | null) ?? null;
    artErr = legacy.error;
  }

  if (artErr || !savedRow) {
    throw new Error(`Failed to persist artifact: ${artErr?.message ?? 'unknown'}`);
  }

  await admin.from('artifact_versions').insert({
    artifact_id: artifactId,
    user_id: params.userId,
    version_number: nextVersion,
    content: params.content ?? null,
    media_url: params.mediaUrl ?? null,
    prompt_note: params.promptNote ?? `Revision v${nextVersion}`,
  });

  const { data: allVersions } = await admin
    .from('artifact_versions')
    .select(ARTIFACT_VERSION_COLUMNS)
    .eq('artifact_id', artifactId)
    .eq('user_id', params.userId)
    .order('version_number', { ascending: true });

  return hydrateUnifiedArtifact(savedRow, allVersions ?? []);
}

export async function patchArtifactMetadata(params: {
  artifactId: string;
  userId: string;
  shareEnabled?: boolean;
  googleDocUrl?: string | null;
  activeFilePath?: string | null;
}): Promise<{ artifact: UnifiedArtifact | null; shareToken: string | null }> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode() || !UUID_REGEX.test(params.artifactId)) {
    const existing = mockArtifacts.get(params.artifactId);
    if (!existing || existing.user_id !== params.userId) {
      return { artifact: null, shareToken: null };
    }
    const nextShareToken =
      params.shareEnabled === undefined
        ? existing.share_token ?? null
        : params.shareEnabled
          ? existing.share_token || crypto.randomUUID().replace(/-/g, '')
          : null;
    const updated: ArtifactRow = {
      ...existing,
      share_token: nextShareToken,
      google_doc_url:
        params.googleDocUrl !== undefined
          ? params.googleDocUrl
          : existing.google_doc_url,
      active_file_path:
        params.activeFilePath !== undefined
          ? params.activeFilePath
          : existing.active_file_path,
      updated_at: now,
    };
    mockArtifacts.set(params.artifactId, updated);
    return {
      artifact: hydrateUnifiedArtifact(
        updated,
        mockArtifactVersions.get(params.artifactId) ?? []
      ),
      shareToken: nextShareToken,
    };
  }

  const { data: existingRow } = await admin
    .from('artifacts')
    .select(ARTIFACT_COLUMNS_V2)
    .eq('id', params.artifactId)
    .eq('user_id', params.userId)
    .maybeSingle();
  if (!existingRow) {
    return { artifact: null, shareToken: null };
  }

  const nextShareToken =
    params.shareEnabled === undefined
      ? existingRow.share_token ?? null
      : params.shareEnabled
        ? existingRow.share_token || crypto.randomUUID().replace(/-/g, '')
        : null;

  const { data: updated, error } = await admin
    .from('artifacts')
    .update({
      ...(params.shareEnabled !== undefined ? { share_token: nextShareToken } : {}),
      ...(params.googleDocUrl !== undefined
        ? { google_doc_url: params.googleDocUrl }
        : {}),
      ...(params.activeFilePath !== undefined
        ? { active_file_path: params.activeFilePath }
        : {}),
    })
    .eq('id', params.artifactId)
    .eq('user_id', params.userId)
    .select(ARTIFACT_COLUMNS_V2)
    .maybeSingle();

  if (error || !updated) {
    return { artifact: null, shareToken: nextShareToken };
  }

  const { data: versionRows } = await admin
    .from('artifact_versions')
    .select(ARTIFACT_VERSION_COLUMNS)
    .eq('artifact_id', params.artifactId)
    .eq('user_id', params.userId)
    .order('version_number', { ascending: true });

  return {
    artifact: hydrateUnifiedArtifact(updated, versionRows ?? []),
    shareToken: updated.share_token ?? nextShareToken,
  };
}

export async function getArtifactByShareToken(
  shareToken: string
): Promise<UnifiedArtifact | null> {
  const token = shareToken.trim();
  if (!token) return null;
  const admin = createAdminSupabaseClient();

  if (!admin || isSupabaseMockMode()) {
    for (const row of mockArtifacts.values()) {
      if (row.share_token === token) {
        return hydrateUnifiedArtifact(
          row,
          mockArtifactVersions.get(row.id) ?? []
        );
      }
    }
    return null;
  }

  const { data: row, error } = await admin
    .from('artifacts')
    .select(ARTIFACT_COLUMNS_V2)
    .eq('share_token', token)
    .maybeSingle();
  if (error || !row) return null;

  const { data: versions } = await admin
    .from('artifact_versions')
    .select(ARTIFACT_VERSION_COLUMNS)
    .eq('artifact_id', row.id)
    .order('version_number', { ascending: true });

  return hydrateUnifiedArtifact(row, versions ?? []);
}
