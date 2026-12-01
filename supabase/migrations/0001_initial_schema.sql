-- ============================================================================
-- 1. EXTENSIONS & AUTH HELPER
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector" WITH SCHEMA extensions;

-- Extracts Clerk User ID (TEXT) from the verified Supabase JWT
CREATE OR REPLACE FUNCTION public.requesting_user_id()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(auth.jwt() ->> 'sub', '');
$$;

-- Auto-updates updated_at columns
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. CORE TABLES
-- ============================================================================

-- Profiles (synced from Clerk webhook or first login)
CREATE TABLE public.profiles (
  id TEXT PRIMARY KEY, -- Clerk user_id
  email TEXT NOT NULL,
  full_name TEXT,
  avatar_url TEXT,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  default_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Encrypted BYOK API Keys per user & provider
CREATE TABLE public.user_api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('gemini', 'openrouter', 'openai', 'anthropic', 'kling', 'tavily')),
  encrypted_key TEXT NOT NULL,
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  key_hint TEXT NOT NULL, -- e.g., "...4a9f"
  is_valid BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

-- Workspaces (Folders / Projects)
CREATE TABLE public.workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'General',
  icon TEXT NOT NULL DEFAULT 'folder',
  color TEXT NOT NULL DEFAULT '#6366F1',
  system_prompt TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Conversation Threads
CREATE TABLE public.threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID REFERENCES public.workspaces(id) ON DELETE SET NULL,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'New Conversation',
  mode TEXT NOT NULL DEFAULT 'chat' CHECK (mode IN ('chat', 'compare', 'studio')),
  active_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  compare_models TEXT[] NOT NULL DEFAULT ARRAY['gemini-4-hydrogen', 'claude-sonnet-4'],
  handoff_summary JSONB, -- Compressed state ledger when switching models mid-thread
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Chat & Split-Compare Messages
CREATE TABLE public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  model_id TEXT,
  compare_group_id UUID, -- Groups parallel responses from a single Split Compare turn
  is_synthesized BOOLEAN NOT NULL DEFAULT FALSE,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{name, type, storagePath, size}]
  citations JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{title, url, snippet}]
  token_usage JSONB,                              -- {promptTokens, completionTokens, estimatedCostUsd}
  error_info JSONB,                               -- {code, message, fallbackUsed}
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Living Canvas Artifacts
CREATE TABLE public.artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  artifact_type TEXT NOT NULL CHECK (artifact_type IN ('code', 'markdown', 'html', 'diagram', 'image', 'video')),
  language TEXT,
  current_version INT NOT NULL DEFAULT 1,
  google_doc_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Living Canvas Version Snapshots
CREATE TABLE public.artifact_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id UUID NOT NULL REFERENCES public.artifacts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  version_number INT NOT NULL,
  content TEXT,      -- Code, Markdown, HTML, or Mermaid source
  media_url TEXT,    -- Storage or Kling AI URL for image/video artifacts
  prompt_note TEXT,  -- Edit instruction that produced this version
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (artifact_id, version_number)
);

-- Multimodal Document Embeddings (PDF / CSV / Text RAG)
CREATE TABLE public.document_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  chunk_index INT NOT NULL,
  content TEXT NOT NULL,
  embedding extensions.vector(768), -- Matches Gemini text-embedding-004 dimensions
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Custom Slash Commands & Prompt Presets
CREATE TABLE public.prompt_presets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  slash_command TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt_template TEXT NOT NULL,
  preferred_model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, slash_command)
);

-- ============================================================================
-- 3. INDEXES & TRIGGERS
-- ============================================================================
CREATE INDEX idx_workspaces_user_id ON public.workspaces(user_id);
CREATE INDEX idx_threads_user_updated ON public.threads(user_id, updated_at DESC);
CREATE INDEX idx_threads_workspace ON public.threads(workspace_id);
CREATE INDEX idx_messages_thread_created ON public.messages(thread_id, created_at ASC);
CREATE INDEX idx_artifacts_thread ON public.artifacts(thread_id);
CREATE INDEX idx_artifact_versions_artifact ON public.artifact_versions(artifact_id, version_number DESC);
CREATE INDEX idx_document_chunks_thread ON public.document_chunks(thread_id);
CREATE INDEX idx_document_chunks_embedding ON public.document_chunks
  USING hnsw (embedding extensions.vector_cosine_ops);

CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER trg_user_api_keys_updated_at BEFORE UPDATE ON public.user_api_keys
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER trg_workspaces_updated_at BEFORE UPDATE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER trg_threads_updated_at BEFORE UPDATE ON public.threads
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER trg_artifacts_updated_at BEFORE UPDATE ON public.artifacts
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Bump parent thread updated_at whenever a new message arrives
CREATE OR REPLACE FUNCTION public.bump_thread_timestamp()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE public.threads SET updated_at = NOW() WHERE id = NEW.thread_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_messages_bump_thread AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.bump_thread_timestamp();

-- ============================================================================
-- 4. ROW-LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artifact_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prompt_presets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "profiles_own_all" ON public.profiles
  FOR ALL USING (id = public.requesting_user_id()) WITH CHECK (id = public.requesting_user_id());

CREATE POLICY "api_keys_own_all" ON public.user_api_keys
  FOR ALL USING (user_id = public.requesting_user_id()) WITH CHECK (user_id = public.requesting_user_id());

CREATE POLICY "workspaces_own_all" ON public.workspaces
  FOR ALL USING (user_id = public.requesting_user_id()) WITH CHECK (user_id = public.requesting_user_id());

CREATE POLICY "threads_own_all" ON public.threads
  FOR ALL USING (user_id = public.requesting_user_id()) WITH CHECK (user_id = public.requesting_user_id());

CREATE POLICY "messages_own_all" ON public.messages
  FOR ALL USING (user_id = public.requesting_user_id()) WITH CHECK (user_id = public.requesting_user_id());

CREATE POLICY "artifacts_own_all" ON public.artifacts
  FOR ALL USING (user_id = public.requesting_user_id()) WITH CHECK (user_id = public.requesting_user_id());

CREATE POLICY "artifact_versions_own_all" ON public.artifact_versions
  FOR ALL USING (user_id = public.requesting_user_id()) WITH CHECK (user_id = public.requesting_user_id());

CREATE POLICY "document_chunks_own_all" ON public.document_chunks
  FOR ALL USING (user_id = public.requesting_user_id()) WITH CHECK (user_id = public.requesting_user_id());

CREATE POLICY "prompt_presets_own_all" ON public.prompt_presets
  FOR ALL USING (user_id = public.requesting_user_id()) WITH CHECK (user_id = public.requesting_user_id());

-- ============================================================================
-- 5. VECTOR SIMILARITY SEARCH RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.match_document_chunks(
  p_thread_id UUID,
  p_query_embedding extensions.vector(768),
  p_match_count INT DEFAULT 5
)
RETURNS TABLE (
  id UUID,
  file_name TEXT,
  content TEXT,
  similarity FLOAT
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    dc.id,
    dc.file_name,
    dc.content,
    1 - (dc.embedding <=> p_query_embedding) AS similarity
  FROM public.document_chunks dc
  WHERE dc.thread_id = p_thread_id
    AND dc.user_id = public.requesting_user_id()
  ORDER BY dc.embedding <=> p_query_embedding
  LIMIT p_match_count;
$$;

-- ============================================================================
-- 6. PRIVATE STORAGE BUCKET & POLICIES
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('workspace-uploads', 'workspace-uploads', FALSE, 26214400) -- 25 MB limit
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "storage_own_folder_select" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'workspace-uploads'
    AND (storage.foldername(name))[1] = public.requesting_user_id()
  );

CREATE POLICY "storage_own_folder_insert" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'workspace-uploads'
    AND (storage.foldername(name))[1] = public.requesting_user_id()
  );

CREATE POLICY "storage_own_folder_delete" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'workspace-uploads'
    AND (storage.foldername(name))[1] = public.requesting_user_id()
  );
