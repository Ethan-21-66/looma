import dns from 'node:dns/promises';

/**
 * Validates custom OpenAI-compatible provider base URLs and protects against SSRF.
 * - `validateProviderBaseUrl`: fast synchronous syntactic & literal IP/hostname guard.
 * - `validateProviderBaseUrlStrict`: resolves DNS records before connecting, blocks private/CGNAT/link-local/loopback/metadata IPs, disallows HTTP in production.
 * - `safeFetchWithSsrfGuard`: validates initial URL + redirects + enforces bounded timeout and response byte cap.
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

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

export function isBlockedIpv4(
  ip: string,
  options: { allowExplicitLoopback127?: boolean } = {}
): boolean {
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!ipv4Match) return false;

  const octets = ipv4Match.slice(1).map((n) => Number.parseInt(n, 10));
  if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b, c, d] = octets;

  if (options.allowExplicitLoopback127 && a === 127 && b === 0 && c === 0 && d === 1) {
    return false;
  }

  // 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10 (CGNAT), 127.0.0.0/8,
  // 169.254.0.0/16 (cloud metadata), 172.16.0.0/12, 192.0.0.0/24, 192.168.0.0/16,
  // 198.18.0.0/15 (benchmarking), >= 224 multicast/reserved
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;

  return false;
}

export function isBlockedIpAddress(
  rawIp: string,
  options: { allowExplicitLoopback?: boolean } = {}
): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  if (isBlockedIpv4(ip, { allowExplicitLoopback127: options.allowExplicitLoopback })) {
    return true;
  }

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:169.254.169.254)
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    return isBlockedIpv4(mapped, { allowExplicitLoopback127: false });
  }

  if (ip === '::' || ip === '::1') {
    return !options.allowExplicitLoopback;
  }

  if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80') || ip.startsWith('ff')) {
    return true;
  }

  return false;
}

export function validateProviderBaseUrl(
  rawUrl: string,
  options: { allowLocalDev?: boolean } = {}
): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Base URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Enter a valid URL (e.g. https://api.groq.com/openai/v1).',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLoopbackHost = hostname === 'localhost' || hostname === '127.0.0.1';
  const allowLocalHttp =
    options.allowLocalDev ?? process.env.NODE_ENV !== 'production';

  if (parsed.protocol === 'http:') {
    if (!isLoopbackHost || !allowLocalHttp) {
      return {
        valid: false,
        error:
          process.env.NODE_ENV === 'production'
            ? 'HTTP custom provider endpoints are disabled in production; use HTTPS.'
            : 'Base URL must use https:// (or http://localhost for local Ollama/LM Studio).',
      };
    }
  } else if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Base URL protocol must be https://.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: 'Credentials must not be embedded in the Base URL.',
    };
  }

  const isIpLiteral =
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':');
  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.local') ||
    (hostname === 'localhost' && !allowLocalHttp) ||
    (isIpLiteral && isBlockedIpAddress(hostname, { allowExplicitLoopback: allowLocalHttp }))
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

export async function validateProviderBaseUrlStrict(
  rawUrl: string,
  options: {
    allowLocalDev?: boolean;
    lookupFn?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  } = {}
): Promise<UrlValidationResult> {
  const syntaxCheck = validateProviderBaseUrl(rawUrl, options);
  if (!syntaxCheck.valid || !syntaxCheck.normalizedUrl) {
    return syntaxCheck;
  }

  const parsed = new URL(syntaxCheck.normalizedUrl);
  const hostname = parsed.hostname.toLowerCase();
  const allowLocal = options.allowLocalDev ?? process.env.NODE_ENV !== 'production';

  // Explicit loopback hostnames permitted only in non-production local dev
  if ((hostname === 'localhost' || hostname === '127.0.0.1') && allowLocal) {
    return syntaxCheck;
  }

  // Raw IP literals were already validated in syntaxCheck
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')) {
    return syntaxCheck;
  }

  const lookup =
    options.lookupFn ??
    ((host: string) => dns.lookup(host, { all: true }));

  try {
    const records = await lookup(hostname);
    if (!records || records.length === 0) {
      return {
        valid: false,
        error: `DNS resolution returned no addresses for "${hostname}".`,
      };
    }

    for (const rec of records) {
      if (isBlockedIpAddress(rec.address, { allowExplicitLoopback: false })) {
        return {
          valid: false,
          error: `Resolved IP address (${rec.address}) belongs to a blocked private/internal network.`,
        };
      }
    }
  } catch {
    return {
      valid: false,
      error: `Unable to resolve hostname "${hostname}" safely.`,
    };
  }

  return syntaxCheck;
}

/**
 * Fetches an external custom provider URL with strict SSRF validation,
 * manual redirect verification, timeout cap, and response byte ceiling.
 */
export async function safeFetchWithSsrfGuard(
  url: string,
  init: RequestInit & { maxResponseBytes?: number; timeoutMs?: number } = {},
  guardOptions: {
    allowLocalDev?: boolean;
    lookupFn?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  } = {}
): Promise<{ status: number; ok: boolean; headers: Headers; text: string }> {
  const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = init.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  let currentUrl = url;

  for (let hop = 0; hop < 3; hop += 1) {
    const check = await validateProviderBaseUrlStrict(currentUrl, guardOptions);
    if (!check.valid) {
      throw new Error(check.error ?? 'Blocked unsafe provider URL.');
    }

    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = init.signal
      ? AbortSignal.any([init.signal, timeoutSignal])
      : timeoutSignal;

    const response = await fetch(currentUrl, {
      ...init,
      redirect: 'manual',
      signal,
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Provider returned an empty redirect.');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = nextUrl;
      continue;
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredBytes = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
        throw new Error(
          `Upstream response exceeded maximum allowed size (${maxBytes} bytes).`
        );
      }
    }

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new Error(
        `Upstream response exceeded maximum allowed size (${maxBytes} bytes).`
      );
    }

    return {
      status: response.status,
      ok: response.ok,
      headers: response.headers,
      text: new TextDecoder().decode(buffer),
    };
  }

  throw new Error('Too many redirects from custom provider endpoint.');
}
