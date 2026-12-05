import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isBlockedIpAddress,
  safeFetchWithSsrfGuard,
  validateProviderBaseUrl,
  validateProviderBaseUrlStrict,
} from '../url-guard';

describe('validateProviderBaseUrl & strict SSRF DNS guard', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('accepts valid HTTPS OpenAI-compatible endpoints and normalizes trailing slash', () => {
    const res = validateProviderBaseUrl('https://api.groq.com/openai/v1/');
    expect(res).toEqual({
      valid: true,
      normalizedUrl: 'https://api.groq.com/openai/v1',
    });
  });

  it('accepts local loopback Ollama endpoints in dev and blocks HTTP in production', () => {
    expect(validateProviderBaseUrl('http://localhost:11434/v1')).toEqual({
      valid: true,
      normalizedUrl: 'http://localhost:11434/v1',
    });
    expect(validateProviderBaseUrl('http://127.0.0.1:11434/v1/')).toEqual({
      valid: true,
      normalizedUrl: 'http://127.0.0.1:11434/v1',
    });

    vi.stubEnv('NODE_ENV', 'production');
    expect(validateProviderBaseUrl('http://localhost:11434/v1').valid).toBe(
      false
    );
  });

  it('blocks SSRF targets including CGNAT, IPv6-mapped IPv4, cloud metadata, and private subnets', () => {
    expect(validateProviderBaseUrl('http://169.254.169.254/latest').valid).toBe(
      false
    );
    expect(validateProviderBaseUrl('https://10.0.0.5/v1').valid).toBe(false);
    expect(validateProviderBaseUrl('https://192.168.1.10/v1').valid).toBe(false);
    expect(
      validateProviderBaseUrl('https://metadata.google.internal/v1').valid
    ).toBe(false);
    expect(isBlockedIpAddress('100.64.0.1')).toBe(true);
    expect(isBlockedIpAddress('::ffff:169.254.169.254')).toBe(true);
  });

  it('blocks hostnames whose DNS records resolve to private/metadata IPs and blocks unsafe redirects', async () => {
    const dnsRebindBlocked = await validateProviderBaseUrlStrict(
      'https://rebind.evil.test/v1',
      {
        lookupFn: async () => [{ address: '169.254.169.254', family: 4 }],
      }
    );
    expect(dnsRebindBlocked.valid).toBe(false);
    expect(dnsRebindBlocked.error).toContain('blocked private/internal');

    const safeDns = await validateProviderBaseUrlStrict(
      'https://api.example.com/v1',
      {
        lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      }
    );
    expect(safeDns.valid).toBe(true);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data/' },
        })
      )
    );

    await expect(
      safeFetchWithSsrfGuard(
        'https://api.example.com/v1/models',
        {},
        { lookupFn: async () => [{ address: '93.184.216.34', family: 4 }] }
      )
    ).rejects.toThrow();
  });

  it('rejects insecure non-localhost HTTP URLs and embedded credentials', () => {
    expect(validateProviderBaseUrl('http://api.deepseek.com/v1').valid).toBe(
      false
    );
    expect(
      validateProviderBaseUrl('https://user:pass@api.groq.com/v1').valid
    ).toBe(false);
  });
});
