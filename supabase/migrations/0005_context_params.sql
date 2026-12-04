-- Looma Sprint 1: Thread system prompt & context metadata (additive, non-breaking)
ALTER TABLE public.threads
  ADD COLUMN IF NOT EXISTS system_prompt TEXT;
