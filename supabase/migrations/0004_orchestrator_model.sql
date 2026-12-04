-- ============================================================================
-- 0004_orchestrator_model.sql: Dedicated Orchestration Layer Model + Active Catalog
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS orchestrator_model TEXT NOT NULL DEFAULT 'gemini-3.5-flash-lite';

ALTER TABLE public.profiles
  ALTER COLUMN default_model SET DEFAULT 'gemini-4-hydrogen';

ALTER TABLE public.threads
  ALTER COLUMN active_model SET DEFAULT 'gemini-4-hydrogen',
  ALTER COLUMN compare_models SET DEFAULT ARRAY['gemini-4-hydrogen', 'claude-sonnet-5-5'];

-- Normalize retired/deprecated model slugs on existing rows
UPDATE public.profiles
SET default_model = 'gemini-4-hydrogen'
WHERE default_model IN (
  'gemini-4-argon',
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.0-flash-001',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
  'claude-sonnet-4',
  'claude-3-5-haiku-latest',
  'gpt-4o',
  'gpt-4o-mini'
);

UPDATE public.profiles
SET orchestrator_model = 'gemini-3.5-flash-lite'
WHERE orchestrator_model IS NULL
   OR orchestrator_model IN (
  'gemini-4-argon',
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'claude-3-5-haiku-latest',
  'gpt-4o-mini'
);

UPDATE public.threads
SET active_model = 'gemini-4-hydrogen'
WHERE active_model IN (
  'gemini-4-argon',
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.0-flash-001',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
  'claude-sonnet-4',
  'claude-3-5-haiku-latest',
  'gpt-4o',
  'gpt-4o-mini'
);
