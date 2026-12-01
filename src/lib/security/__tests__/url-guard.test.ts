import { describe, expect, it } from 'vitest';
import { validateProviderBaseUrl } from '../url-guard';

describe('validateProviderBaseUrl', () => {
  it('accepts valid HTTPS OpenAI-compatible endpoints and normalizes trailing slash', () => {
    const res = validateProviderBaseUrl('https://api.groq.com/openai/v1/');
    expect(res).toEqual({
      valid: true,
      normalizedUrl: 'https://api.groq.com/openai/v1',
    });
  });

  it('accepts local loopback Ollama endpoints', () => {
    expect(validateProviderBaseUrl('http://localhost:11434/v1')).toEqual({
      valid: true,
      normalizedUrl: 'http://localhost:11434/v1',
    });
    expect(validateProviderBaseUrl('http://127.0.0.1:11434/v1/')).toEqual({
      valid: true,
      normalizedUrl: 'http://127.0.0.1:11434/v1',
    });
  });

  it('blocks SSRF targets including cloud metadata and private LAN subnets', () => {
    expect(validateProviderBaseUrl('http://169.254.169.254/latest').valid).toBe(
      false
    );
    expect(validateProviderBaseUrl('https://10.0.0.5/v1').valid).toBe(false);
    expect(validateProviderBaseUrl('https://192.168.1.10/v1').valid).toBe(false);
    expect(
      validateProviderBaseUrl('https://metadata.google.internal/v1').valid
    ).toBe(false);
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
