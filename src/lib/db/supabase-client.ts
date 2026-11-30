'use client';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { getSupabaseConfig } from './env';

export function createBrowserSupabaseClient(
  getToken: () => Promise<string | null>
): SupabaseClient<Database> | null {
  const { url, anonKey, mockMode } = getSupabaseConfig();
  if (mockMode) {
    return null;
  }

  return createClient<Database>(url, anonKey, {
    async accessToken() {
      return (await getToken()) ?? null;
    },
  });
}
