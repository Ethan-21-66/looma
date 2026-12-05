import {
  getClientEnv,
  getServerEnv,
  isPlaceholderValue,
  validateEnvDiagnostics,
} from '@/lib/env';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  mockMode: boolean;
}

export function getSupabaseConfig(): SupabaseConfig {
  const client = getClientEnv();
  const server = typeof window === 'undefined' ? getServerEnv() : null;
  const diag = typeof window === 'undefined' ? validateEnvDiagnostics() : null;

  const url = client.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const anonKey =
    client.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    client.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    '';
  const serviceRoleKey = server?.SUPABASE_SERVICE_ROLE_KEY ?? '';

  const isProd = process.env.NODE_ENV === 'production';
  const hasPlaceholder = isPlaceholderValue(url) || isPlaceholderValue(anonKey);

  return {
    url,
    anonKey,
    serviceRoleKey,
    mockMode: diag
      ? diag.mockMode
      : isProd
        ? false
        : hasPlaceholder,
  };
}

export function isSupabaseMockMode(): boolean {
  return getSupabaseConfig().mockMode;
}
