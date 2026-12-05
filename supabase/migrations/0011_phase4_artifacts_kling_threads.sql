-- Phase 4: Living Canvas Artifact Persistence & Sharing, Studio Idempotency/Mirroring/Favorites
--
-- ROLLBACK NOTES:
--   DROP INDEX IF EXISTS idx_studio_jobs_user_idempotency;
--   ALTER TABLE public.studio_jobs
--     DROP COLUMN IF EXISTS is_favorite,
--     DROP COLUMN IF EXISTS storage_path,
--     DROP COLUMN IF EXISTS idempotency_key;
--   DROP INDEX IF EXISTS idx_artifacts_share_token;
--   ALTER TABLE public.artifacts
--     DROP COLUMN IF EXISTS share_token,
--     DROP COLUMN IF EXISTS active_file_path,
--     DROP COLUMN IF EXISTS files;

ALTER TABLE public.artifacts
  ADD COLUMN IF NOT EXISTS files JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS active_file_path TEXT,
  ADD COLUMN IF NOT EXISTS share_token TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_artifacts_share_token
  ON public.artifacts(share_token)
  WHERE share_token IS NOT NULL;

ALTER TABLE public.studio_jobs
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS storage_path TEXT,
  ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_studio_jobs_user_idempotency
  ON public.studio_jobs(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
