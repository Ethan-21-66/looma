-- ============================================================================
-- 0003_gemini_4_defaults.sql: Upgrade default models from retired Gemini 2.5
-- ============================================================================

ALTER TABLE public.profiles
  ALTER COLUMN default_model SET DEFAULT 'gemini-4-carbon';

ALTER TABLE public.threads
  ALTER COLUMN active_model SET DEFAULT 'gemini-4-carbon',
  ALTER COLUMN compare_models SET DEFAULT ARRAY['gemini-4-carbon', 'claude-sonnet-4'];

UPDATE public.profiles
SET default_model = 'gemini-4-carbon'
WHERE default_model IN ('gemini-2.5-pro', 'gemini-1.5-pro');

UPDATE public.profiles
SET default_model = 'gemini-3.8-flash'
WHERE default_model IN ('gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash');

UPDATE public.threads
SET active_model = 'gemini-4-carbon'
WHERE active_model IN ('gemini-2.5-pro', 'gemini-1.5-pro');

UPDATE public.threads
SET active_model = 'gemini-3.8-flash'
WHERE active_model IN ('gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash');
