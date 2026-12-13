import { describe, expect, it, vi } from 'vitest';
import {
  buildContentSecurityPolicy,
  generateCspNonce,
} from '@/lib/security/csp';
import nextConfig from '../../../../next.config';

function parseDirectives(csp: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const raw of csp.split(';')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const spaceIdx = trimmed.indexOf(' ');
    if (spaceIdx === -1) {
      map.set(trimmed, '');
    } else {
      map.set(trimmed.slice(0, spaceIdx), trimmed.slice(spaceIdx + 1));
    }
  }
  return map;
}

describe('CSP nonce builder & HSTS configuration', () => {
  it('generates unique valid base64 nonces across consecutive calls', () => {
    const nonces = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const nonce = generateCspNonce();
      expect(nonce).toMatch(/^[A-Za-z0-9+/=]+$/);
      expect(nonce.length).toBeGreaterThanOrEqual(16);
      nonces.add(nonce);
    }
    expect(nonces.size).toBe(20);
  });

  it('builds strict production CSP with nonce and strict-dynamic and NO unsafe-inline/unsafe-eval in script-src', () => {
    const nonce = generateCspNonce();
    const csp = buildContentSecurityPolicy({ nonce, isProd: true });
    const directives = parseDirectives(csp);

    const scriptSrc = directives.get('script-src') ?? '';
    expect(scriptSrc).toContain(`'nonce-${nonce}'`);
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).toContain('https://*.clerk.accounts.dev');
    expect(scriptSrc).toContain('https://*.clerk.com');
    expect(scriptSrc).toContain('https://challenges.cloudflare.com');
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");

    // Preserved directives
    expect(directives.get('default-src')).toBe("'self'");
    expect(directives.get('style-src')).toBe("'self' 'unsafe-inline'");
    expect(directives.get('img-src')).toBe("'self' data: blob: https:");
    expect(directives.get('font-src')).toBe("'self' data: https:");
    expect(directives.get('media-src')).toBe("'self' blob: https:");
    expect(directives.get('connect-src')).toContain('https://*.clerk.com');
    expect(directives.get('connect-src')).toContain('https://*.supabase.co');
    expect(directives.get('connect-src')).toContain('wss://*.supabase.co');
    expect(directives.get('connect-src')).toContain('https://*.ingest.sentry.io');
    expect(directives.get('connect-src')).toContain('https://api.tavily.com');
    expect(directives.get('connect-src')).not.toContain('127.0.0.1');
    expect(directives.get('connect-src')).not.toContain('localhost');
    expect(directives.get('frame-src')).toContain('https://challenges.cloudflare.com');
    expect(directives.get('worker-src')).toBe("'self' blob:");
    expect(directives.get('object-src')).toBe("'none'");
    expect(directives.get('base-uri')).toBe("'self'");
    expect(directives.get('form-action')).toBe("'self'");
    expect(directives.get('frame-ancestors')).toBe("'none'");
  });

  it('builds development CSP allowing HMR unsafe-eval and unsafe-inline alongside nonce', () => {
    const nonce = generateCspNonce();
    const csp = buildContentSecurityPolicy({ nonce, isProd: false });
    const directives = parseDirectives(csp);

    const scriptSrc = directives.get('script-src') ?? '';
    expect(scriptSrc).toContain(`'nonce-${nonce}'`);
    expect(scriptSrc).toContain("'unsafe-eval'");
    expect(scriptSrc).toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'strict-dynamic'");
  });

  it('sets HSTS in production and omits static Content-Security-Policy in next.config.ts', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const entries = await nextConfig.headers!();
      const globalRule = entries.find((entry) => entry.source === '/(.*)');
      const headerMap = new Map(
        (globalRule?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value])
      );

      expect(headerMap.has('content-security-policy')).toBe(false);
      expect(headerMap.get('strict-transport-security')).toBe(
        'max-age=63072000; includeSubDomains; preload'
      );
      expect(headerMap.get('x-frame-options')).toBe('DENY');
      expect(headerMap.get('x-content-type-options')).toBe('nosniff');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
