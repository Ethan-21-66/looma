-- ============================================================================
-- 0008_phase1_foundations_atomic_schema.sql
-- Phase 1 Foundations: Strict RLS, Atomic Usage Ledger, Bootstrap RPC,
-- Composite Indexes, Idempotent Message Keys & Telemetry Columns.
-- ============================================================================

-- 1. Hardened workspaces color default (Signal Vermilion #E04422)
ALTER TABLE public.workspaces
  ALTER COLUMN color SET DEFAULT '#E04422';

-- 2. Key rotation versioning & message idempotency keys
ALTER TABLE public.user_api_keys
  ADD COLUMN IF NOT EXISTS key_version INT NOT NULL DEFAULT 1;

ALTER TABLE public.custom_providers
  ADD COLUMN IF NOT EXISTS key_version INT NOT NULL DEFAULT 1;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS client_message_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_user_client_msg
  ON public.messages(user_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

-- 3. Extend routing_logs with Phase 1 telemetry fields (TTFT, cached/reasoning tokens, fallback, request_id)
ALTER TABLE public.routing_logs
  ADD COLUMN IF NOT EXISTS ttft_ms INT,
  ADD COLUMN IF NOT EXISTS cached_tokens INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reasoning_tokens INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fallback_used BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS request_id TEXT;

-- 4. Insert-only Atomic Usage Ledger (replaces read-modify-write accumulation)
CREATE TABLE IF NOT EXISTS public.usage_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  thread_id UUID REFERENCES public.threads(id) ON DELETE SET NULL,
  message_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  request_id TEXT,
  input_tokens INT NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INT NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cached_tokens INT NOT NULL DEFAULT 0 CHECK (cached_tokens >= 0),
  reasoning_tokens INT NOT NULL DEFAULT 0 CHECK (reasoning_tokens >= 0),
  cost_usd NUMERIC(12,6) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usage_ledger_user_created
  ON public.usage_ledger(user_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_ledger_request_model
  ON public.usage_ledger(user_id, request_id, model_id)
  WHERE request_id IS NOT NULL;

-- 5. Missing Composite Hot-Path Indexes
CREATE INDEX IF NOT EXISTS idx_threads_user_workspace_updated
  ON public.threads(user_id, workspace_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_thread_created
  ON public.messages(thread_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_messages_user_created
  ON public.messages(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_artifacts_thread_updated
  ON public.artifacts(thread_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_artifacts_user_created
  ON public.artifacts(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_document_chunks_thread_user
  ON public.document_chunks(thread_id, user_id);

CREATE INDEX IF NOT EXISTS idx_routing_logs_user_created
  ON public.routing_logs(user_id, created_at DESC);

-- 6. Strict RLS Policies (TO authenticated + non-null requesting_user_id())
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artifact_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_ledger ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_own_all" ON public.profiles;
CREATE POLICY "profiles_own_all" ON public.profiles
  FOR ALL TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND id = public.requesting_user_id())
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND id = public.requesting_user_id());

DROP POLICY IF EXISTS "api_keys_own_all" ON public.user_api_keys;
CREATE POLICY "api_keys_own_all" ON public.user_api_keys
  FOR ALL TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id())
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

DROP POLICY IF EXISTS "workspaces_own_all" ON public.workspaces;
CREATE POLICY "workspaces_own_all" ON public.workspaces
  FOR ALL TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id())
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

DROP POLICY IF EXISTS "threads_own_all" ON public.threads;
CREATE POLICY "threads_own_all" ON public.threads
  FOR ALL TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id())
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

DROP POLICY IF EXISTS "messages_own_all" ON public.messages;
CREATE POLICY "messages_own_all" ON public.messages
  FOR ALL TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id())
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

DROP POLICY IF EXISTS "artifacts_own_all" ON public.artifacts;
CREATE POLICY "artifacts_own_all" ON public.artifacts
  FOR ALL TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id())
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

DROP POLICY IF EXISTS "artifact_versions_own_all" ON public.artifact_versions;
CREATE POLICY "artifact_versions_own_all" ON public.artifact_versions
  FOR ALL TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id())
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

DROP POLICY IF EXISTS "document_chunks_own_all" ON public.document_chunks;
CREATE POLICY "document_chunks_own_all" ON public.document_chunks
  FOR ALL TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id())
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

DROP POLICY IF EXISTS "Users can view own custom providers" ON public.custom_providers;
DROP POLICY IF EXISTS "Users can insert own custom providers" ON public.custom_providers;
DROP POLICY IF EXISTS "Users can update own custom providers" ON public.custom_providers;
DROP POLICY IF EXISTS "Users can delete own custom providers" ON public.custom_providers;
DROP POLICY IF EXISTS "custom_providers_own_all" ON public.custom_providers;
CREATE POLICY "custom_providers_own_all" ON public.custom_providers
  FOR ALL TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id())
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

DROP POLICY IF EXISTS "Users can view own custom models" ON public.custom_models;
DROP POLICY IF EXISTS "Users can insert own custom models" ON public.custom_models;
DROP POLICY IF EXISTS "Users can update own custom models" ON public.custom_models;
DROP POLICY IF EXISTS "Users can delete own custom models" ON public.custom_models;
DROP POLICY IF EXISTS "custom_models_own_all" ON public.custom_models;
CREATE POLICY "custom_models_own_all" ON public.custom_models
  FOR ALL TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id())
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

DROP POLICY IF EXISTS "usage_ledger_own_read" ON public.usage_ledger;
CREATE POLICY "usage_ledger_own_read" ON public.usage_ledger
  FOR SELECT TO authenticated
  USING (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

DROP POLICY IF EXISTS "usage_ledger_own_insert" ON public.usage_ledger;
CREATE POLICY "usage_ledger_own_insert" ON public.usage_ledger
  FOR INSERT TO authenticated
  WITH CHECK (public.requesting_user_id() IS NOT NULL AND user_id = public.requesting_user_id());

-- 7. Fix match_document_chunks so service-role RPC & authenticated JWT both scope strictly by user_id
DROP FUNCTION IF EXISTS public.match_document_chunks(UUID, extensions.vector, INT);
CREATE OR REPLACE FUNCTION public.match_document_chunks(
  p_thread_id UUID,
  p_query_embedding extensions.vector(768),
  p_match_count INT DEFAULT 5,
  p_user_id TEXT DEFAULT NULL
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
    AND dc.user_id = COALESCE(NULLIF(p_user_id, ''), public.requesting_user_id())
  ORDER BY dc.embedding <=> p_query_embedding
  LIMIT p_match_count;
$$;

-- 8. Atomic Insert-Only Usage Ledger RPC
CREATE OR REPLACE FUNCTION public.record_usage_ledger_atomic(
  p_user_id TEXT,
  p_thread_id UUID DEFAULT NULL,
  p_message_id UUID DEFAULT NULL,
  p_provider TEXT DEFAULT 'unknown',
  p_model_id TEXT DEFAULT 'unknown',
  p_request_id TEXT DEFAULT NULL,
  p_input_tokens INT DEFAULT 0,
  p_output_tokens INT DEFAULT 0,
  p_cached_tokens INT DEFAULT 0,
  p_reasoning_tokens INT DEFAULT 0,
  p_cost_usd NUMERIC DEFAULT 0
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO public.usage_ledger (
    user_id,
    thread_id,
    message_id,
    provider,
    model_id,
    request_id,
    input_tokens,
    output_tokens,
    cached_tokens,
    reasoning_tokens,
    cost_usd
  )
  VALUES (
    p_user_id,
    p_thread_id,
    p_message_id,
    COALESCE(NULLIF(p_provider, ''), 'unknown'),
    COALESCE(NULLIF(p_model_id, ''), 'unknown'),
    NULLIF(p_request_id, ''),
    GREATEST(0, COALESCE(p_input_tokens, 0)),
    GREATEST(0, COALESCE(p_output_tokens, 0)),
    GREATEST(0, COALESCE(p_cached_tokens, 0)),
    GREATEST(0, COALESCE(p_reasoning_tokens, 0)),
    GREATEST(0, COALESCE(p_cost_usd, 0))
  )
  ON CONFLICT (user_id, request_id, model_id)
    WHERE request_id IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- 9. Single-Roundtrip Race-Safe Bootstrap RPC
CREATE OR REPLACE FUNCTION public.get_workspace_bootstrap(
  p_user_id TEXT,
  p_email TEXT DEFAULT NULL,
  p_thread_limit INT DEFAULT 40
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_safe_email TEXT;
  v_profile JSONB;
  v_workspaces JSONB;
  v_threads JSONB;
  v_key_providers JSONB;
BEGIN
  v_safe_email := COALESCE(NULLIF(TRIM(p_email), ''), p_user_id || '@local.looma.dev');

  -- Idempotent profile upsert handles pre-webhook API race conditions safely
  INSERT INTO public.profiles (id, email)
  VALUES (p_user_id, v_safe_email)
  ON CONFLICT (id) DO NOTHING;

  -- Idempotent workspace bootstrap if user has zero workspaces
  IF NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.user_id = p_user_id) THEN
    INSERT INTO public.workspaces (user_id, name, icon, color, system_prompt, sort_order)
    VALUES
      (p_user_id, 'General', 'folder', '#E04422', 'Provide clear, well-structured, concise answers.', 0),
      (p_user_id, 'Engineering', 'code', '#10B981', 'Focus on clean architecture, type-safe production code, edge cases, and verifiable commands.', 1),
      (p_user_id, 'Research', 'compass', '#F59E0B', 'Prioritize verified facts, compare tradeoffs objectively, and cite sources clearly.', 2)
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT jsonb_build_object(
    'id', p.id,
    'email', p.email,
    'full_name', p.full_name,
    'avatar_url', p.avatar_url,
    'onboarding_completed', p.onboarding_completed,
    'default_model', p.default_model,
    'orchestrator_model', p.orchestrator_model
  )
  INTO v_profile
  FROM public.profiles p
  WHERE p.id = p_user_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', w.id,
      'name', w.name,
      'icon', w.icon,
      'color', w.color,
      'systemPrompt', w.system_prompt,
      'sortOrder', w.sort_order
    ) ORDER BY w.sort_order ASC, w.created_at ASC
  ), '[]'::jsonb)
  INTO v_workspaces
  FROM public.workspaces w
  WHERE w.user_id = p_user_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', t.id,
      'workspace_id', t.workspace_id,
      'title', t.title,
      'mode', t.mode,
      'active_model', t.active_model,
      'compare_models', t.compare_models,
      'updated_at', t.updated_at
    ) ORDER BY t.updated_at DESC
  ), '[]'::jsonb)
  INTO v_threads
  FROM (
    SELECT id, workspace_id, title, mode, active_model, compare_models, updated_at
    FROM public.threads
    WHERE user_id = p_user_id
      AND deleted_at IS NULL
    ORDER BY updated_at DESC
    LIMIT LEAST(100, GREATEST(1, COALESCE(p_thread_limit, 40)))
  ) t;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'provider', k.provider,
      'keyHint', k.key_hint,
      'keyVersion', k.key_version,
      'updatedAt', k.updated_at
    ) ORDER BY k.provider ASC
  ), '[]'::jsonb)
  INTO v_key_providers
  FROM public.user_api_keys k
  WHERE k.user_id = p_user_id;

  RETURN jsonb_build_object(
    'profile', COALESCE(v_profile, '{}'::jsonb),
    'workspaces', v_workspaces,
    'recentThreads', v_threads,
    'keyProviders', v_key_providers
  );
END;
$$;

-- Restrict RPC execute privileges strictly (prevent anon SECURITY DEFINER execution via PostgREST)
REVOKE ALL ON FUNCTION public.match_document_chunks(UUID, extensions.vector(768), INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_document_chunks(UUID, extensions.vector(768), INT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_usage_ledger_atomic(TEXT, UUID, UUID, TEXT, TEXT, TEXT, INT, INT, INT, INT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_usage_ledger_atomic(TEXT, UUID, UUID, TEXT, TEXT, TEXT, INT, INT, INT, INT, NUMERIC) TO service_role;

REVOKE ALL ON FUNCTION public.get_workspace_bootstrap(TEXT, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_workspace_bootstrap(TEXT, TEXT, INT) TO service_role;

-- ============================================================================
-- ROLLBACK NOTES (run manually only if reverting 0008):
-- DROP FUNCTION IF EXISTS public.get_workspace_bootstrap(TEXT, TEXT, INT);
-- DROP FUNCTION IF EXISTS public.record_usage_ledger_atomic(TEXT, UUID, UUID, TEXT, TEXT, TEXT, INT, INT, INT, INT, NUMERIC);
-- DROP TABLE IF EXISTS public.usage_ledger;
-- DROP INDEX IF EXISTS idx_messages_user_client_msg;
-- DROP INDEX IF EXISTS idx_messages_user_created;
-- DROP INDEX IF EXISTS idx_artifacts_thread_updated;
-- DROP INDEX IF EXISTS idx_artifacts_user_created;
-- DROP INDEX IF EXISTS idx_document_chunks_thread_user;
-- ALTER TABLE public.messages DROP COLUMN IF EXISTS client_message_id;
-- ALTER TABLE public.user_api_keys DROP COLUMN IF EXISTS key_version;
-- ALTER TABLE public.custom_providers DROP COLUMN IF EXISTS key_version;
-- ALTER TABLE public.routing_logs DROP COLUMN IF EXISTS ttft_ms, DROP COLUMN IF EXISTS cached_tokens, DROP COLUMN IF EXISTS reasoning_tokens, DROP COLUMN IF EXISTS fallback_used, DROP COLUMN IF EXISTS request_id;
-- ============================================================================
