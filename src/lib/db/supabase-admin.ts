import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { getSupabaseConfig } from './env';

export function createAdminSupabaseClient(): SupabaseClient<Database> | null {
  const { url, serviceRoleKey, mockMode } = getSupabaseConfig();
  if (mockMode || !serviceRoleKey || serviceRoleKey.includes('eyJ...')) {
    return null;
  }

  return createClient<Database>(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
