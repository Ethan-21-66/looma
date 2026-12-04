-- ============================================================================
-- 0006_roadmap_10_10_core.sql: Idempotent Roadmap 10/10 Core Schema & Indexes
-- Preserves 0005_context_params.sql safely via IF NOT EXISTS guards.
-- ============================================================================

-- 0. Harden requesting_user_id() so unauthenticated anon JWTs evaluate to NULL
CREATE OR REPLACE FUNCTION public.requesting_user_id()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(auth.jwt() ->> 'sub', '');
$$;

-- 1. Extend threads
ALTER TABLE public.threads
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS system_prompt TEXT,
  ADD COLUMN IF NOT EXISTS pinned_context JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS share_token TEXT,
  ADD COLUMN IF NOT EXISTS share_include_attachments BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.threads
  ALTER COLUMN compare_models SET DEFAULT ARRAY['gemini-4-hydrogen', 'claude-sonnet-5-5'];

CREATE UNIQUE INDEX IF NOT EXISTS idx_threads_share_token
  ON public.threads(share_token)
  WHERE share_token IS NOT NULL;

-- 2. Extend messages
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS parent_message_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS branch_index INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS feedback_rating SMALLINT CHECK (feedback_rating IN (-1, 1)),
  ADD COLUMN IF NOT EXISTS feedback_reason TEXT,
  ADD COLUMN IF NOT EXISTS reasoning_text TEXT,
  ADD COLUMN IF NOT EXISTS reasoning_ms INT,
  ADD COLUMN IF NOT EXISTS routed_from TEXT,
  ADD COLUMN IF NOT EXISTS routing_reason TEXT,
  ADD COLUMN IF NOT EXISTS tool_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS latency_ms INT,
  ADD COLUMN IF NOT EXISTS cost_usd NUMERIC(10,6);

-- 3. Extend prompt_presets cleanly without breaking 0001 columns
CREATE TABLE IF NOT EXISTS public.prompt_presets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  slash_command TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt_template TEXT NOT NULL DEFAULT '',
  preferred_model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, slash_command)
);

ALTER TABLE public.prompt_presets
  ADD COLUMN IF NOT EXISTS template TEXT,
  ADD COLUMN IF NOT EXISTS variables JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'chat';

-- 4. Arena Evaluations table
CREATE TABLE IF NOT EXISTS public.arena_evals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  thread_id UUID REFERENCES public.threads(id) ON DELETE SET NULL,
  compare_group_id UUID,
  blind_mode BOOLEAN NOT NULL DEFAULT FALSE,
  winner_model TEXT,
  judge_model TEXT,
  judge_scores JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  lineup_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Smart Routing & Telemetry Logs table
CREATE TABLE IF NOT EXISTS public.routing_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  thread_id UUID REFERENCES public.threads(id) ON DELETE SET NULL,
  policy TEXT,
  selected_model TEXT NOT NULL,
  reason TEXT,
  latency_ms INT,
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  baseline_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Media Studio Persistent Jobs table
CREATE TABLE IF NOT EXISTS public.studio_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'kling',
  mode TEXT NOT NULL CHECK (mode IN ('t2i', 'i2v', 'i2i')),
  prompt TEXT NOT NULL,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
  progress INT NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  result_url TEXT,
  error_message TEXT,
  cost_usd NUMERIC(10,6),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_studio_jobs_updated_at ON public.studio_jobs;
CREATE TRIGGER trg_studio_jobs_updated_at
  BEFORE UPDATE ON public.studio_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- 7. Composite & Hot-Path Indexes (<25ms target)
CREATE INDEX IF NOT EXISTS idx_threads_user_workspace_updated
  ON public.threads(user_id, workspace_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_threads_deleted_at
  ON public.threads(user_id, deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_thread_created
  ON public.messages(thread_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_messages_parent_branch
  ON public.messages(parent_message_id, branch_index);

CREATE INDEX IF NOT EXISTS idx_routing_logs_user_created
  ON public.routing_logs(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_arena_evals_user_created
  ON public.arena_evals(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_studio_jobs_user_created
  ON public.studio_jobs(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_prompt_presets_user_sort
  ON public.prompt_presets(user_id, sort_order ASC);

-- 8. Row-Level Security (Strict public.requesting_user_id())
ALTER TABLE public.prompt_presets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arena_evals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routing_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "prompt_presets_own_all" ON public.prompt_presets;
CREATE POLICY "prompt_presets_own_all" ON public.prompt_presets
  FOR ALL
  TO authenticated
  USING (
    public.requesting_user_id() IS NOT NULL
    AND user_id = public.requesting_user_id()
  )
  WITH CHECK (
    public.requesting_user_id() IS NOT NULL
    AND user_id = public.requesting_user_id()
  );

DROP POLICY IF EXISTS "arena_evals_own_all" ON public.arena_evals;
CREATE POLICY "arena_evals_own_all" ON public.arena_evals
  FOR ALL
  TO authenticated
  USING (
    public.requesting_user_id() IS NOT NULL
    AND user_id = public.requesting_user_id()
  )
  WITH CHECK (
    public.requesting_user_id() IS NOT NULL
    AND user_id = public.requesting_user_id()
  );

DROP POLICY IF EXISTS "routing_logs_own_all" ON public.routing_logs;
CREATE POLICY "routing_logs_own_all" ON public.routing_logs
  FOR ALL
  TO authenticated
  USING (
    public.requesting_user_id() IS NOT NULL
    AND user_id = public.requesting_user_id()
  )
  WITH CHECK (
    public.requesting_user_id() IS NOT NULL
    AND user_id = public.requesting_user_id()
  );

DROP POLICY IF EXISTS "studio_jobs_own_all" ON public.studio_jobs;
CREATE POLICY "studio_jobs_own_all" ON public.studio_jobs
  FOR ALL
  TO authenticated
  USING (
    public.requesting_user_id() IS NOT NULL
    AND user_id = public.requesting_user_id()
  )
  WITH CHECK (
    public.requesting_user_id() IS NOT NULL
    AND user_id = public.requesting_user_id()
  );
