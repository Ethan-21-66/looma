import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { getSupabaseConfig } from './env';

const SUPABASE_FETCH_TIMEOUT_MS = 12_000;

let cachedAdminClient: SupabaseClient<Database> | null = null;
let cachedConfigKey = '';

function fetchWithBoundedTimeout(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(SUPABASE_FETCH_TIMEOUT_MS);
  const signal = init?.signal
    ? AbortSignal.any([init.signal, timeoutSignal])
    : timeoutSignal;
  return fetch(input, { ...init, signal });
}

/**
 * Returns a pooled admin Supabase client with bounded upstream request timeouts.
 */
export function createAdminSupabaseClient(): SupabaseClient<Database> | null {
  const { url, serviceRoleKey, mockMode } = getSupabaseConfig();
  if (mockMode || !serviceRoleKey || serviceRoleKey.includes('eyJ...')) {
    cachedAdminClient = null;
    cachedConfigKey = '';
    return null;
  }

  const configKey = `${url}::${serviceRoleKey.slice(-8)}`;
  if (cachedAdminClient && cachedConfigKey === configKey) {
    return cachedAdminClient;
  }

  cachedAdminClient = createClient<Database>(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      fetch: fetchWithBoundedTimeout,
    },
  });
  cachedConfigKey = configKey;
  return cachedAdminClient;
}
