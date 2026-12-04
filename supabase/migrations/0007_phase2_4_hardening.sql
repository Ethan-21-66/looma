-- ============================================================================
-- 0007_phase2_4_hardening.sql: Resumable Message Status & Arena Eval Models
-- ============================================================================

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'complete'
    CHECK (status IN ('streaming', 'complete', 'stopped'));

CREATE INDEX IF NOT EXISTS idx_messages_thread_status
  ON public.messages(thread_id, status)
  WHERE status = 'streaming';

ALTER TABLE public.arena_evals
  ADD COLUMN IF NOT EXISTS models TEXT[] NOT NULL DEFAULT ARRAY[]::text[];
