-- Phase 5: Server-Persisted Onboarding & Appearance Preferences
--
-- ROLLBACK NOTES:
--   ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_theme_preference_check;
--   ALTER TABLE public.profiles
--     DROP COLUMN IF EXISTS theme_preference,
--     DROP COLUMN IF EXISTS reduced_motion_override,
--     DROP COLUMN IF EXISTS ambient_motion;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS ambient_motion BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS reduced_motion_override BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS theme_preference TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_theme_preference_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_theme_preference_check
      CHECK (theme_preference IS NULL OR theme_preference IN ('dark', 'light'));
  END IF;
END $$;
