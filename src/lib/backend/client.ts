import { z } from 'zod';

const BridgeStatusResponseSchema = z.object({
  status: z.string(),
  service: z.string().optional(),
  version: z.string().optional(),
  auth_enabled: z.boolean().optional(),
  vercel_mode: z.boolean().optional(),
  capabilities: z.array(z.string()).optional(),
});

const LegacyHealthResponseSchema = z.object({
  status: z.string(),
});

const BridgeCompressResponseSchema = z.object({
  summary: z.string(),
  originalTokens: z.number().int().nonnegative(),
  compressedTokens: z.number().int().nonnegative(),
  keptRecent: z.number().int().nonnegative(),
});

export interface BackendHealthStatus {
  configured: boolean;
  ok: boolean;
  status: 'connected' | 'unconfigured' | 'error';
  latencyMs: number;
  version?: string;
  capabilities?: string[];
  message?: string;
}

export interface BridgeCompressInput {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  maxTokens?: number;
  keepRecent?: number;
  model?: string;
  requestId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export type BridgeCompressResult = z.infer<typeof BridgeCompressResponseSchema>;

function assertServerRuntime(): void {
  if (typeof window !== 'undefined' && !process.env.VITEST) {
    throw new Error(
      'src/lib/backend/client.ts must only be called on the server.'
    );
  }
}

export function resolveBackendBaseUrl(): string | null {
  assertServerRuntime();
  const raw = (
    process.env.LOOMA_BACKEND_URL ||
    process.env.NEXT_PUBLIC_BACKEND_URL ||
    ''
  ).trim();
  if (!raw) return null;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function isBackendConfigured(): boolean {
  return resolveBackendBaseUrl() !== null;
}

function buildBridgeHeaders(requestId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const secret = process.env.LOOMA_BACKEND_SHARED_SECRET?.trim();
  if (secret) {
    headers['X-Looma-Service-Token'] = secret;
  }
  if (requestId?.trim()) {
    headers['X-Request-Id'] = requestId.trim();
  }
  return headers;
}

function createCombinedSignal(
  timeoutMs: number,
  callerSignal?: AbortSignal
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!callerSignal) {
    return timeoutSignal;
  }
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  return callerSignal;
}

export async function checkBackendHealth(opts?: {
  requestId?: string;
  timeoutMs?: number;
}): Promise<BackendHealthStatus> {
  assertServerRuntime();
  const baseUrl = resolveBackendBaseUrl();
  if (!baseUrl) {
    return {
      configured: false,
      ok: false,
      status: 'unconfigured',
      latencyMs: 0,
      message: 'LOOMA_BACKEND_URL is not configured.',
    };
  }

  const startedAt = performance.now();
  const timeoutMs = opts?.timeoutMs ?? 2500;
  const headers = buildBridgeHeaders(opts?.requestId);

  try {
    let res = await fetch(`${baseUrl}/api/bridge/status`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });

    if (res.status === 404) {
      res = await fetch(`${baseUrl}/health`, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });
    }

    const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));

    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        status: 'error',
        latencyMs,
        message: `Backend responded with HTTP ${res.status}.`,
      };
    }

    const rawJson: unknown = await res.json();
    const bridgeParsed = BridgeStatusResponseSchema.safeParse(rawJson);
    if (bridgeParsed.success && bridgeParsed.data.status === 'ok') {
      return {
        configured: true,
        ok: true,
        status: 'connected',
        latencyMs,
        version: bridgeParsed.data.version,
        capabilities: bridgeParsed.data.capabilities,
      };
    }

    const legacyParsed = LegacyHealthResponseSchema.safeParse(rawJson);
    if (legacyParsed.success && legacyParsed.data.status === 'ok') {
      return {
        configured: true,
        ok: true,
        status: 'connected',
        latencyMs,
      };
    }

    return {
      configured: true,
      ok: false,
      status: 'error',
      latencyMs,
      message: 'Backend returned an unexpected health payload.',
    };
  } catch (err) {
    const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
    return {
      configured: true,
      ok: false,
      status: 'error',
      latencyMs,
      message:
        err instanceof Error
          ? err.message
          : 'Failed to reach Python backend.',
    };
  }
}

export async function compressWithBackend(
  input: BridgeCompressInput
): Promise<BridgeCompressResult | null> {
  assertServerRuntime();
  const baseUrl = resolveBackendBaseUrl();
  if (!baseUrl || input.messages.length === 0) {
    return null;
  }

  const timeoutMs = input.timeoutMs ?? 6000;
  const headers = {
    ...buildBridgeHeaders(input.requestId),
    'Content-Type': 'application/json',
  };

  try {
    const res = await fetch(`${baseUrl}/api/bridge/compress`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        messages: input.messages,
        max_tokens: input.maxTokens ?? 1200,
        keep_recent: input.keepRecent ?? 4,
        model: input.model ?? 'gpt-4o-mini',
      }),
      signal: createCombinedSignal(timeoutMs, input.signal),
      cache: 'no-store',
    });

    if (!res.ok) {
      return null;
    }

    const rawJson: unknown = await res.json();
    const parsed = BridgeCompressResponseSchema.safeParse(rawJson);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
