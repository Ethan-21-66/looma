export interface SupabaseConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  mockMode: boolean;
}

function isPlaceholder(value: string | undefined, markers: string[]): boolean {
  if (!value || value.trim().length === 0) return true;
  return markers.some((marker) => value.includes(marker));
}

export function getSupabaseConfig(): SupabaseConfig {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const explicitMock = process.env.SUPABASE_MOCK_MODE === 'true';

  const hasValidUrl =
    !isPlaceholder(url, ['your-project.supabase.co', 'placeholder']) &&
    (url.startsWith('https://') || url.startsWith('http://'));
  const hasValidAnon = !isPlaceholder(anonKey, ['eyJ...', 'placeholder']);

  const isProd = process.env.NODE_ENV === 'production';

  return {
    url,
    anonKey,
    serviceRoleKey,
    mockMode: isProd ? false : explicitMock || !hasValidUrl || !hasValidAnon,
  };
}

export function isSupabaseMockMode(): boolean {
  return getSupabaseConfig().mockMode;
}
