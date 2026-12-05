-- ============================================================================
-- 0009_phase2_model_normalization_keys.sql
-- Phase 2: Idempotent normalization of retired model IDs across stored
-- profiles, threads, messages, and prompt_presets, plus key_version defaults.
-- ============================================================================

-- 1. Update schema defaults for active model catalog
ALTER TABLE public.profiles
  ALTER COLUMN default_model SET DEFAULT 'gemini-4-hydrogen',
  ALTER COLUMN orchestrator_model SET DEFAULT 'gemini-3.5-flash-lite';

ALTER TABLE public.threads
  ALTER COLUMN active_model SET DEFAULT 'gemini-4-hydrogen',
  ALTER COLUMN compare_models SET DEFAULT ARRAY['gemini-4-hydrogen', 'claude-sonnet-5-5'];

-- 2. Normalize retired models in profiles
UPDATE public.profiles
SET
  default_model = 'gemini-4-hydrogen',
  updated_at = NOW()
WHERE default_model IN (
  'gemini-4-argon', 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite',
  'gemini-2.0-flash', 'gemini-2.0-flash-001', 'gemini-2.0-flash-lite',
  'gemini-1.5-pro', 'gemini-1.5-flash', 'gemini-1.5-flash-latest',
  'gemini-pro', 'gemini-1.0-pro', 'claude-sonnet-4', 'claude-sonnet-4-5',
  'claude-3-5-haiku-latest', 'gpt-4o', 'gpt-4o-mini'
);

UPDATE public.profiles
SET
  orchestrator_model = 'gemini-3.5-flash-lite',
  updated_at = NOW()
WHERE orchestrator_model IN (
  'gemini-4-argon', 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite',
  'gemini-2.0-flash', 'gemini-2.0-flash-001', 'gemini-2.0-flash-lite',
  'gemini-1.5-pro', 'gemini-1.5-flash', 'gemini-1.5-flash-latest',
  'gemini-pro', 'gemini-1.0-pro', 'claude-sonnet-4', 'claude-sonnet-4-5',
  'claude-3-5-haiku-latest', 'gpt-4o', 'gpt-4o-mini'
);

-- 3. Normalize retired active_model & compare_models array on threads
UPDATE public.threads
SET active_model = CASE
  WHEN active_model = 'auto-route' THEN 'auto'
  ELSE 'gemini-4-hydrogen'
END
WHERE active_model IN (
  'auto-route', 'gemini-4-argon', 'gemini-2.5-pro', 'gemini-2.5-flash',
  'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-2.0-flash-001',
  'gemini-2.0-flash-lite', 'gemini-1.5-pro', 'gemini-1.5-flash',
  'gemini-1.5-flash-latest', 'gemini-pro', 'gemini-1.0-pro',
  'claude-sonnet-4', 'claude-sonnet-4-5', 'claude-3-5-haiku-latest',
  'gpt-4o', 'gpt-4o-mini'
);

UPDATE public.threads t
SET compare_models = COALESCE(
  (
    SELECT ARRAY(
      SELECT CASE
        WHEN elem IN ('claude-sonnet-4', 'claude-sonnet-4-5') THEN 'claude-sonnet-5-5'
        WHEN elem IN ('claude-3-5-haiku-latest') THEN 'claude-haiku-5-5'
        WHEN elem IN ('gpt-4o', 'gpt-4o-mini') THEN 'gpt-6.2-sol'
        WHEN elem IN (
          'gemini-4-argon', 'gemini-2.5-pro', 'gemini-2.5-flash',
          'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-2.0-flash-001',
          'gemini-2.0-flash-lite', 'gemini-1.5-pro', 'gemini-1.5-flash',
          'gemini-1.5-flash-latest', 'gemini-pro', 'gemini-1.0-pro'
        ) THEN 'gemini-4-hydrogen'
        ELSE elem
      END
      FROM UNNEST(t.compare_models) AS elem
    )
  ),
  ARRAY['gemini-4-hydrogen', 'claude-sonnet-5-5']
)
WHERE EXISTS (
  SELECT 1
  FROM UNNEST(t.compare_models) AS elem
  WHERE elem IN (
    'gemini-4-argon', 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite',
    'gemini-2.0-flash', 'gemini-2.0-flash-001', 'gemini-2.0-flash-lite',
    'gemini-1.5-pro', 'gemini-1.5-flash', 'gemini-1.5-flash-latest',
    'gemini-pro', 'gemini-1.0-pro', 'claude-sonnet-4', 'claude-sonnet-4-5',
    'claude-3-5-haiku-latest', 'gpt-4o', 'gpt-4o-mini'
  )
);

-- 4. Normalize stored messages.model_id and prompt_presets.preferred_model
UPDATE public.messages
SET model_id = 'gemini-4-hydrogen'
WHERE model_id IN (
  'gemini-4-argon', 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite',
  'gemini-2.0-flash', 'gemini-2.0-flash-001', 'gemini-2.0-flash-lite',
  'gemini-1.5-pro', 'gemini-1.5-flash', 'gemini-1.5-flash-latest',
  'gemini-pro', 'gemini-1.0-pro', 'claude-sonnet-4', 'claude-sonnet-4-5',
  'claude-3-5-haiku-latest', 'gpt-4o', 'gpt-4o-mini'
);

UPDATE public.prompt_presets
SET preferred_model = 'gemini-4-hydrogen'
WHERE preferred_model IN (
  'gemini-4-argon', 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite',
  'gemini-2.0-flash', 'gemini-2.0-flash-001', 'gemini-2.0-flash-lite',
  'gemini-1.5-pro', 'gemini-1.5-flash', 'gemini-1.5-flash-latest',
  'gemini-pro', 'gemini-1.0-pro', 'claude-sonnet-4', 'claude-sonnet-4-5',
  'claude-3-5-haiku-latest', 'gpt-4o', 'gpt-4o-mini'
);

-- ============================================================================
-- ROLLBACK NOTES:
-- Data normalization updates legacy retired slugs cleanly to active models;
-- historical rows cannot be automatically reverted to retired slugs once overwritten.
-- Schema column defaults can be reverted by altering column defaults if needed.
-- ============================================================================
