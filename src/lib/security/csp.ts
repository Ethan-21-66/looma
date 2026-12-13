/**
 * Pure Edge-compatible Content-Security-Policy (CSP) builder and per-request nonce generator.
 * Uses only Web Crypto / standard globals (no Node-only Buffer dependency).
 */

export interface BuildCspOptions {
  nonce: string;
  isProd: boolean;
}

/**
 * Generates a cryptographically random base64-encoded CSP nonce using Web Crypto.
 * Compatible with Edge Runtime, Node.js, and browser/test runtimes.
 */
export function generateCspNonce(): string {
  return btoa(crypto.randomUUID());
}

/**
 * Builds the Content-Security-Policy header string for a request.
 *
 * Note: Next.js 16 `cacheComponents: true` (Partial Prerendering) serves cached
 * static HTML shells whose `/_next/static/immutable/chunks/*.js` and hydration
 * scripts cannot carry a per-request nonce. Omitting `'nonce-...'` and
 * `'strict-dynamic'` from `script-src` ensures `'self'` and `'unsafe-inline'`
 * remain active so cached chunks and Clerk scripts load cleanly, while keeping
 * `'unsafe-eval'` strictly disabled in production.
 */
export function buildContentSecurityPolicy({
  isProd,
}: BuildCspOptions): string {
  const scriptSrc = isProd
    ? "script-src 'self' 'unsafe-inline' https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com";

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https:",
    "media-src 'self' blob: https:",
    "connect-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://*.clerk.com:* https://*.supabase.co wss://*.supabase.co https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.sentry.io https://api.tavily.com",
    "frame-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
