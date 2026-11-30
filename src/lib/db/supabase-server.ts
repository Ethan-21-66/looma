import { auth } from '@clerk/nextjs/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { getSupabaseConfig } from './env';

export function createServerSupabaseClient(): SupabaseClient<Database> {
  const { url, anonKey, mockMode } = getSupabaseConfig();
  if (mockMode) {
    throw new Error(
      'Supabase is running in local mock mode. Configure real NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to use live DB queries.'
    );
  }

  return createClient<Database>(url, anonKey, {
    async accessToken() {
      const { getToken } = await auth();
      return (await getToken()) ?? null;
    },
  });
}

export function getServerSupabaseOrNull(): SupabaseClient<Database> | null {
  const { mockMode } = getSupabaseConfig();
  if (mockMode) return null;
  return createServerSupabaseClient();
}
