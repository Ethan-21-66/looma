/**
 * Validates custom OpenAI-compatible provider base URLs and protects against SSRF.
 * Allows https:// public endpoints and explicit local dev runtimes (localhost / 127.0.0.1 for Ollama/LM Studio),
 * while rejecting cloud metadata IPs and private LAN subnets.
 */
export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  '0.0.0.0',
  '::',
  '[::]',
]);

function isBlockedPrivateIpv4(hostname: string): boolean {
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(
    hostname
  );
  if (!ipv4Match) return false;

  const octets = ipv4Match.slice(1).map((n) => Number.parseInt(n, 10));
  if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b] = octets;

  // Allow explicit loopback 127.0.0.1 (used by Ollama / LM Studio)
  if (a === 127 && b === 0 && octets[2] === 0 && octets[3] === 1) {
    return false;
  }

  // Block 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8 (other loopback), 169.254.0.0/16 (cloud metadata),
  // 172.16.0.0/12, 192.168.0.0/16, multicast/reserved >= 224
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;

  return false;
}

export function validateProviderBaseUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Base URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Enter a valid URL (e.g. https://api.groq.com/openai/v1).' };
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1';

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    return {
      valid: false,
      error: 'Base URL must use https:// (or http://localhost for local Ollama/LM Studio).',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: 'Credentials must not be embedded in the Base URL.',
    };
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.internal') ||
    hostname === '[::1]' ||
    hostname === '::1' ||
    hostname.startsWith('[fc') ||
    hostname.startsWith('[fd') ||
    hostname.startsWith('[fe80') ||
    hostname.startsWith('[::ffff:') ||
    isBlockedPrivateIpv4(hostname)
  ) {
    return {
      valid: false,
      error: 'Private network or metadata hostnames are not permitted.',
    };
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return {
    valid: true,
    normalizedUrl: `${parsed.origin}${cleanPath}`,
  };
}
