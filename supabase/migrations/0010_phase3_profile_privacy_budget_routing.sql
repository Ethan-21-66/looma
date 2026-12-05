-- Phase 3: Server-Persisted Privacy Mode, Routing Policy, Budget Caps & Orchestrator Source Telemetry
--
-- ROLLBACK NOTES:
--   ALTER TABLE public.routing_logs DROP CONSTRAINT IF EXISTS routing_logs_orchestrator_source_check;
--   ALTER TABLE public.routing_logs DROP COLUMN IF EXISTS orchestrator_source;
--   ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_routing_policy_check;
--   ALTER TABLE public.profiles DROP COLUMN IF EXISTS daily_budget_cap_usd;
--   ALTER TABLE public.profiles DROP COLUMN IF EXISTS budget_cap_usd;
--   ALTER TABLE public.profiles DROP COLUMN IF EXISTS routing_policy;
--   ALTER TABLE public.profiles DROP COLUMN IF EXISTS privacy_mode;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS privacy_mode BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS routing_policy TEXT NOT NULL DEFAULT 'best_quality',
  ADD COLUMN IF NOT EXISTS budget_cap_usd NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS daily_budget_cap_usd NUMERIC(10, 2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_routing_policy_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_routing_policy_check
      CHECK (routing_policy IN ('best_quality', 'fastest', 'cheapest', 'privacy_first'));
  END IF;
END $$;

ALTER TABLE public.routing_logs
  ADD COLUMN IF NOT EXISTS orchestrator_source TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'routing_logs_orchestrator_source_check'
  ) THEN
    ALTER TABLE public.routing_logs
      ADD CONSTRAINT routing_logs_orchestrator_source_check
      CHECK (orchestrator_source IS NULL OR orchestrator_source IN ('llm', 'heuristic'));
  END IF;
END $$;
