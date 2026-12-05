-- ============================================================================
-- 0013_phase7_revoke_anon_rpc_execute.sql
-- Phase 7 Security Fix: Revoke default PUBLIC/anon/authenticated EXECUTE
-- privileges on SECURITY DEFINER RPCs exposed via PostgREST so unauthenticated
-- callers holding NEXT_PUBLIC_SUPABASE_ANON_KEY cannot enumerate or mutate
-- arbitrary user rows via /rest/v1/rpc/*.
--
-- ROLLBACK NOTES:
--   GRANT EXECUTE ON FUNCTION public.get_workspace_bootstrap(TEXT, TEXT, INT) TO anon, authenticated;
--   GRANT EXECUTE ON FUNCTION public.record_usage_ledger_atomic(TEXT, UUID, UUID, TEXT, TEXT, TEXT, INT, INT, INT, INT, NUMERIC) TO anon, authenticated;
--   GRANT EXECUTE ON FUNCTION public.match_document_chunks(UUID, extensions.vector(768), INT, TEXT) TO anon;
-- ============================================================================

REVOKE ALL ON FUNCTION public.get_workspace_bootstrap(TEXT, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_workspace_bootstrap(TEXT, TEXT, INT) TO service_role;

REVOKE ALL ON FUNCTION public.record_usage_ledger_atomic(TEXT, UUID, UUID, TEXT, TEXT, TEXT, INT, INT, INT, INT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_usage_ledger_atomic(TEXT, UUID, UUID, TEXT, TEXT, TEXT, INT, INT, INT, INT, NUMERIC) TO service_role;

REVOKE ALL ON FUNCTION public.match_document_chunks(UUID, extensions.vector(768), INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_document_chunks(UUID, extensions.vector(768), INT, TEXT) TO authenticated, service_role;

-- Clean up the Phase 7 RLS verification probe record if present
DELETE FROM public.workspaces WHERE user_id = 'user_rls_probe';
DELETE FROM public.profiles WHERE id = 'user_rls_probe';
