-- ============================================================================
-- 0014_vercel_prod_upgrades.sql
-- Vercel Production Upgrades:
--   1. Indexed external_task_id column on studio_jobs (O(1) webhook lookup)
--   2. Atomic monthly/daily spend aggregation RPC (get_user_monthly_and_daily_spend)
--   3. Expand user_api_keys.provider CHECK constraint to support groq/mistral/cohere
--
-- ROLLBACK NOTES:
--   DROP FUNCTION IF EXISTS public.get_user_monthly_and_daily_spend(TEXT, TIMESTAMPTZ, TIMESTAMPTZ);
--   DROP INDEX IF EXISTS public.idx_studio_jobs_external_task_id;
--   ALTER TABLE public.studio_jobs DROP COLUMN IF EXISTS external_task_id;
-- ============================================================================

-- 1. Indexed external_task_id on studio_jobs for O(1) webhook routing
ALTER TABLE public.studio_jobs
  ADD COLUMN IF NOT EXISTS external_task_id TEXT;

CREATE INDEX IF NOT EXISTS idx_studio_jobs_external_task_id
  ON public.studio_jobs(external_task_id)
  WHERE external_task_id IS NOT NULL;

UPDATE public.studio_jobs
SET external_task_id = settings->>'externalTaskId'
WHERE external_task_id IS NULL
  AND settings IS NOT NULL
  AND settings ? 'externalTaskId'
  AND NULLIF(settings->>'externalTaskId', '') IS NOT NULL;

-- 2. Single-query SQL spend aggregation for pre-stream budget cap checks
CREATE OR REPLACE FUNCTION public.get_user_monthly_and_daily_spend(
  p_user_id TEXT,
  p_month_start TIMESTAMPTZ,
  p_day_start TIMESTAMPTZ
)
RETURNS TABLE (
  daily_spend_usd NUMERIC,
  monthly_spend_usd NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ledger_totals AS (
    SELECT
      COALESCE(SUM(CASE WHEN created_at >= p_day_start THEN GREATEST(0, cost_usd) ELSE 0 END), 0) AS daily_usd,
      COALESCE(SUM(GREATEST(0, cost_usd)), 0) AS monthly_usd
    FROM public.usage_ledger
    WHERE user_id = p_user_id
      AND created_at >= p_month_start
  ),
  msg_totals AS (
    SELECT
      COALESCE(
        SUM(
          CASE
            WHEN created_at >= p_day_start THEN
              GREATEST(0, COALESCE(cost_usd, NULLIF(token_usage->>'estimatedCostUsd', '')::NUMERIC, 0))
            ELSE 0
          END
        ),
        0
      ) AS daily_usd,
      COALESCE(
        SUM(
          GREATEST(0, COALESCE(cost_usd, NULLIF(token_usage->>'estimatedCostUsd', '')::NUMERIC, 0))
        ),
        0
      ) AS monthly_usd
    FROM public.messages
    WHERE user_id = p_user_id
      AND role = 'assistant'
      AND created_at >= p_month_start
  )
  SELECT
    GREATEST(ledger_totals.daily_usd, msg_totals.daily_usd) AS daily_spend_usd,
    GREATEST(ledger_totals.monthly_usd, msg_totals.monthly_usd) AS monthly_spend_usd
  FROM ledger_totals, msg_totals;
$$;

REVOKE ALL ON FUNCTION public.get_user_monthly_and_daily_spend(TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_monthly_and_daily_spend(TEXT, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;

-- 3. Expand user_api_keys.provider CHECK constraint to support groq, mistral, cohere BYOK
DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  FOR v_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.user_api_keys'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%provider%'
  LOOP
    EXECUTE format('ALTER TABLE public.user_api_keys DROP CONSTRAINT IF EXISTS %I', v_constraint);
  END LOOP;
END $$;

ALTER TABLE public.user_api_keys
  ADD CONSTRAINT user_api_keys_provider_check
  CHECK (provider IN ('gemini', 'openrouter', 'openai', 'anthropic', 'groq', 'mistral', 'cohere', 'kling', 'tavily'));
