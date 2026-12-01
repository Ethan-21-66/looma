-- ============================================================================
-- 0002_custom_models.sql: Custom OpenAI-Compatible Providers & Models
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.custom_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  encrypted_key TEXT,
  iv TEXT,
  auth_tag TEXT,
  key_hint TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS public.custom_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES public.custom_providers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  model_slug TEXT NOT NULL,
  display_name TEXT NOT NULL,
  context_window INT NOT NULL DEFAULT 128000,
  supports_vision BOOLEAN NOT NULL DEFAULT FALSE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider_id, model_slug)
);

CREATE INDEX IF NOT EXISTS idx_custom_providers_user ON public.custom_providers(user_id);
CREATE INDEX IF NOT EXISTS idx_custom_models_user ON public.custom_models(user_id, provider_id);

DROP TRIGGER IF EXISTS custom_providers_updated_at ON public.custom_providers;
CREATE TRIGGER custom_providers_updated_at
  BEFORE UPDATE ON public.custom_providers
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================

ALTER TABLE public.custom_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_models ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own custom providers" ON public.custom_providers;
CREATE POLICY "Users can view own custom providers"
  ON public.custom_providers
  FOR SELECT
  USING (public.requesting_user_id() = user_id);

DROP POLICY IF EXISTS "Users can insert own custom providers" ON public.custom_providers;
CREATE POLICY "Users can insert own custom providers"
  ON public.custom_providers
  FOR INSERT
  WITH CHECK (public.requesting_user_id() = user_id);

DROP POLICY IF EXISTS "Users can update own custom providers" ON public.custom_providers;
CREATE POLICY "Users can update own custom providers"
  ON public.custom_providers
  FOR UPDATE
  USING (public.requesting_user_id() = user_id)
  WITH CHECK (public.requesting_user_id() = user_id);

DROP POLICY IF EXISTS "Users can delete own custom providers" ON public.custom_providers;
CREATE POLICY "Users can delete own custom providers"
  ON public.custom_providers
  FOR DELETE
  USING (public.requesting_user_id() = user_id);

DROP POLICY IF EXISTS "Users can view own custom models" ON public.custom_models;
CREATE POLICY "Users can view own custom models"
  ON public.custom_models
  FOR SELECT
  USING (public.requesting_user_id() = user_id);

DROP POLICY IF EXISTS "Users can insert own custom models" ON public.custom_models;
CREATE POLICY "Users can insert own custom models"
  ON public.custom_models
  FOR INSERT
  WITH CHECK (public.requesting_user_id() = user_id);

DROP POLICY IF EXISTS "Users can update own custom models" ON public.custom_models;
CREATE POLICY "Users can update own custom models"
  ON public.custom_models
  FOR UPDATE
  USING (public.requesting_user_id() = user_id)
  WITH CHECK (public.requesting_user_id() = user_id);

DROP POLICY IF EXISTS "Users can delete own custom models" ON public.custom_models;
CREATE POLICY "Users can delete own custom models"
  ON public.custom_models
  FOR DELETE
  USING (public.requesting_user_id() = user_id);
