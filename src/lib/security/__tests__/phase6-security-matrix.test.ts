import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorPayloadSchema } from '@/lib/api/contracts';
import { classifyStreamError } from '@/lib/ai/error-classify';
import {
  buildContentSecurityPolicy,
  generateCspNonce,
} from '@/lib/security/csp';
import { resetRateLimiterForTests } from '@/lib/security/rate-limit';
import { validateProviderBaseUrlStrict } from '@/lib/security/url-guard';
import nextConfig from '../../../../next.config';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import {
  GET as artifactsGet,
  PATCH as artifactsPatch,
  POST as artifactsPost,
} from '@/app/api/artifacts/route';
import { POST as chatPost } from '@/app/api/chat/route';
import {
  GET as compareEvalGet,
  POST as compareEvalPost,
} from '@/app/api/compare/eval/route';
import { POST as comparePost } from '@/app/api/compare/route';
import { POST as enhancePost } from '@/app/api/enhance/route';
import { POST as exportGoogleDocsPost } from '@/app/api/export/google-docs/route';
import { POST as handoffPost } from '@/app/api/handoff/route';
import {
  DELETE as keysDelete,
  GET as keysGet,
  POST as keysPost,
} from '@/app/api/keys/route';
import {
  DELETE as mediaDelete,
  GET as mediaGet,
  POST as mediaPost,
} from '@/app/api/media/route';
import {
  DELETE as messagesDelete,
  GET as messagesGet,
  PATCH as messagesPatch,
} from '@/app/api/messages/route';
import { GET as liveModelsGet } from '@/app/api/models/live/route';
import {
  DELETE as modelsDelete,
  GET as modelsGet,
  POST as modelsPost,
} from '@/app/api/models/route';
import {
  DELETE as presetsDelete,
  GET as presetsGet,
  PATCH as presetsPatch,
  POST as presetsPost,
} from '@/app/api/presets/route';
import {
  DELETE as profileDelete,
  GET as profileGet,
  PATCH as profilePatch,
} from '@/app/api/profile/route';
import { POST as providerTestPost } from '@/app/api/providers/test/route';
import { GET as routingLogsGet } from '@/app/api/routing-logs/route';
import { POST as searchPost } from '@/app/api/search/route';
import {
  DELETE as studioJobDelete,
  GET as studioJobGet,
  PATCH as studioJobPatch,
} from '@/app/api/studio/jobs/[id]/route';
import {
  GET as studioJobsGet,
  POST as studioJobsPost,
} from '@/app/api/studio/jobs/route';
import { POST as studioReaperPost } from '@/app/api/studio/reaper/route';
import { POST as klingWebhookPost } from '@/app/api/studio/webhooks/kling/route';
import {
  DELETE as threadsDelete,
  GET as threadsGet,
  PATCH as threadsPatch,
  POST as threadsPost,
} from '@/app/api/threads/route';
import { POST as threadSharePost } from '@/app/api/threads/share/route';
import { POST as titlePost } from '@/app/api/title/route';
import { POST as uploadPost } from '@/app/api/upload/route';
import { GET as usageGet } from '@/app/api/usage/route';
import { POST as clerkWebhookPost } from '@/app/api/webhooks/clerk/route';
import {
  DELETE as workspacesDelete,
  GET as workspacesGet,
  PATCH as workspacesPatch,
  POST as workspacesPost,
} from '@/app/api/workspaces/route';

function makeReq(method: string, path: string, body?: unknown): Request {
  const init: RequestInit = {
    method,
    headers: {
      host: 'localhost:3000',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
  };
  if (body !== undefined && method !== 'GET' && method !== 'DELETE') {
    init.body = JSON.stringify(body);
  }
  return new Request(`http://localhost:3000${path}`, init);
}

async function expectUnauthorizedEnvelope(res: Response, label: string) {
  expect(res.status, `${label} status`).toBe(401);
  expect(res.headers.get('x-request-id'), `${label} x-request-id`).toBeTruthy();
  const payload = (await res.json()) as Record<string, unknown>;
  const parsed = ApiErrorPayloadSchema.safeParse(payload);
  expect(parsed.success, `${label} ApiErrorPayload schema`).toBe(true);
  expect(payload.code, `${label} code`).toBe('AUTH_REQUIRED');
  expect(payload.status, `${label} payload status`).toBe(401);
  expect(typeof payload.requestId, `${label} requestId`).toBe('string');
}

describe('Phase 6 Security Audit Matrix', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimiterForTests();
    vi.stubEnv('SUPABASE_MOCK_MODE', 'true');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('enforces 401 AUTH_REQUIRED + x-request-id + unified error envelope across every protected route', async () => {
    mockAuth.mockResolvedValue({ userId: null });

    const jobParams = { params: Promise.resolve({ id: 'job-nonexistent-1' }) };

    const checks: Array<{ label: string; run: () => Promise<Response> }> = [
      { label: 'GET /api/artifacts', run: () => artifactsGet(makeReq('GET', '/api/artifacts')) },
      { label: 'POST /api/artifacts', run: () => artifactsPost(makeReq('POST', '/api/artifacts', {})) },
      { label: 'PATCH /api/artifacts', run: () => artifactsPatch(makeReq('PATCH', '/api/artifacts', {})) },
      { label: 'POST /api/chat', run: () => chatPost(makeReq('POST', '/api/chat', {})) },
      { label: 'POST /api/compare', run: () => comparePost(makeReq('POST', '/api/compare', {})) },
      { label: 'GET /api/compare/eval', run: () => compareEvalGet(makeReq('GET', '/api/compare/eval')) },
      { label: 'POST /api/compare/eval', run: () => compareEvalPost(makeReq('POST', '/api/compare/eval', {})) },
      { label: 'POST /api/enhance', run: () => enhancePost(makeReq('POST', '/api/enhance', {})) },
      { label: 'POST /api/export/google-docs', run: () => exportGoogleDocsPost(makeReq('POST', '/api/export/google-docs', {})) },
      { label: 'POST /api/handoff', run: () => handoffPost(makeReq('POST', '/api/handoff', {})) },
      { label: 'GET /api/keys', run: () => keysGet(makeReq('GET', '/api/keys')) },
      { label: 'POST /api/keys', run: () => keysPost(makeReq('POST', '/api/keys', {})) },
      { label: 'DELETE /api/keys', run: () => keysDelete(makeReq('DELETE', '/api/keys?provider=openai')) },
      { label: 'GET /api/media', run: () => mediaGet(makeReq('GET', '/api/media')) },
      { label: 'POST /api/media', run: () => mediaPost(makeReq('POST', '/api/media', {})) },
      { label: 'DELETE /api/media', run: () => mediaDelete(makeReq('DELETE', '/api/media?id=m1')) },
      { label: 'GET /api/messages', run: () => messagesGet(makeReq('GET', '/api/messages?threadId=t1')) },
      { label: 'PATCH /api/messages', run: () => messagesPatch(makeReq('PATCH', '/api/messages', {})) },
      { label: 'DELETE /api/messages', run: () => messagesDelete(makeReq('DELETE', '/api/messages?id=msg1')) },
      { label: 'GET /api/models', run: () => modelsGet(makeReq('GET', '/api/models')) },
      { label: 'POST /api/models', run: () => modelsPost(makeReq('POST', '/api/models', {})) },
      { label: 'DELETE /api/models', run: () => modelsDelete(makeReq('DELETE', '/api/models?id=mod1')) },
      { label: 'GET /api/models/live', run: () => liveModelsGet(makeReq('GET', '/api/models/live')) },
      { label: 'GET /api/presets', run: () => presetsGet(makeReq('GET', '/api/presets')) },
      { label: 'POST /api/presets', run: () => presetsPost(makeReq('POST', '/api/presets', {})) },
      { label: 'PATCH /api/presets', run: () => presetsPatch(makeReq('PATCH', '/api/presets', {})) },
      { label: 'DELETE /api/presets', run: () => presetsDelete(makeReq('DELETE', '/api/presets?id=p1')) },
      { label: 'GET /api/profile', run: () => profileGet(makeReq('GET', '/api/profile')) },
      { label: 'PATCH /api/profile', run: () => profilePatch(makeReq('PATCH', '/api/profile', {})) },
      { label: 'DELETE /api/profile', run: () => profileDelete(makeReq('DELETE', '/api/profile')) },
      { label: 'POST /api/providers/test', run: () => providerTestPost(makeReq('POST', '/api/providers/test', {})) },
      { label: 'GET /api/routing-logs', run: () => routingLogsGet(makeReq('GET', '/api/routing-logs')) },
      { label: 'POST /api/search', run: () => searchPost(makeReq('POST', '/api/search', {})) },
      { label: 'GET /api/studio/jobs', run: () => studioJobsGet(makeReq('GET', '/api/studio/jobs')) },
      { label: 'POST /api/studio/jobs', run: () => studioJobsPost(makeReq('POST', '/api/studio/jobs', {})) },
      { label: 'GET /api/studio/jobs/[id]', run: () => studioJobGet(makeReq('GET', '/api/studio/jobs/job-1'), jobParams) },
      { label: 'PATCH /api/studio/jobs/[id]', run: () => studioJobPatch(makeReq('PATCH', '/api/studio/jobs/job-1', {}), jobParams) },
      { label: 'DELETE /api/studio/jobs/[id]', run: () => studioJobDelete(makeReq('DELETE', '/api/studio/jobs/job-1'), jobParams) },
      { label: 'POST /api/studio/reaper', run: () => studioReaperPost(makeReq('POST', '/api/studio/reaper')) },
      { label: 'GET /api/threads', run: () => threadsGet(makeReq('GET', '/api/threads')) },
      { label: 'POST /api/threads', run: () => threadsPost(makeReq('POST', '/api/threads', {})) },
      { label: 'PATCH /api/threads', run: () => threadsPatch(makeReq('PATCH', '/api/threads', {})) },
      { label: 'DELETE /api/threads', run: () => threadsDelete(makeReq('DELETE', '/api/threads?id=t1')) },
      { label: 'POST /api/threads/share', run: () => threadSharePost(makeReq('POST', '/api/threads/share', {})) },
      { label: 'POST /api/title', run: () => titlePost(makeReq('POST', '/api/title', {})) },
      { label: 'POST /api/upload', run: () => uploadPost(makeReq('POST', '/api/upload')) },
      { label: 'GET /api/usage', run: () => usageGet(makeReq('GET', '/api/usage')) },
      { label: 'GET /api/workspaces', run: () => workspacesGet(makeReq('GET', '/api/workspaces')) },
      { label: 'POST /api/workspaces', run: () => workspacesPost(makeReq('POST', '/api/workspaces', {})) },
      { label: 'PATCH /api/workspaces', run: () => workspacesPatch(makeReq('PATCH', '/api/workspaces', {})) },
      { label: 'DELETE /api/workspaces', run: () => workspacesDelete(makeReq('DELETE', '/api/workspaces?id=w1')) },
    ];

    for (const check of checks) {
      const res = await check.run();
      await expectUnauthorizedEnvelope(res, check.label);
    }
  });

  it('rejects cross-origin mutating requests with 403 FORBIDDEN even when Clerk session exists', async () => {
    mockAuth.mockResolvedValue({ userId: 'user-csrf-check' });

    const crossOriginHeaders = {
      host: 'localhost:3000',
      origin: 'https://attacker.example.com',
      'content-type': 'application/json',
    };

    const mutated = [
      threadsPost(
        new Request('http://localhost:3000/api/threads', {
          method: 'POST',
          headers: crossOriginHeaders,
          body: JSON.stringify({ title: 'csrf' }),
        })
      ),
      keysPost(
        new Request('http://localhost:3000/api/keys', {
          method: 'POST',
          headers: crossOriginHeaders,
          body: JSON.stringify({ provider: 'openai', apiKey: 'sk-test' }),
        })
      ),
      profilePatch(
        new Request('http://localhost:3000/api/profile', {
          method: 'PATCH',
          headers: crossOriginHeaders,
          body: JSON.stringify({ full_name: 'Hacked' }),
        })
      ),
      studioJobsPost(
        new Request('http://localhost:3000/api/studio/jobs', {
          method: 'POST',
          headers: crossOriginHeaders,
          body: JSON.stringify({ jobType: 'text-to-image', prompt: 'test' }),
        })
      ),
    ];

    const responses = await Promise.all(mutated);
    for (const res of responses) {
      expect(res.status).toBe(403);
      expect(res.headers.get('x-request-id')).toBeTruthy();
      const body = (await res.json()) as { code: string; status: number };
      expect(body.code).toBe('FORBIDDEN');
      expect(body.status).toBe(403);
    }
  });

  it('rejects forged or missing Svix headers on /api/webhooks/clerk and invalid HMAC on /api/studio/webhooks/kling', async () => {
    vi.stubEnv('CLERK_WEBHOOK_SIGNING_SECRET', 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw');

    const forgedClerkReq = new NextRequest('http://localhost:3000/api/webhooks/clerk', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'svix-id': 'msg_forged',
        'svix-timestamp': String(Math.floor(Date.now() / 1000)),
        'svix-signature': 'v1,invalidSignatureBase64==',
      },
      body: JSON.stringify({ type: 'user.created', data: { id: 'evil_user' } }),
    });

    const clerkRes = await clerkWebhookPost(forgedClerkReq);
    expect(clerkRes.status).toBe(400);
    expect(clerkRes.headers.get('x-request-id')).toBeTruthy();

    vi.stubEnv('KLING_WEBHOOK_SECRET', 'kling_test_secret_123');
    const forgedKlingReq = new Request('http://localhost:3000/api/studio/webhooks/kling', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-kling-signature': 'deadbeef0000',
      },
      body: JSON.stringify({ task_id: 'task_forged', task_status: 'succeed' }),
    });

    const klingRes = await klingWebhookPost(forgedKlingReq);
    expect(klingRes.status).toBe(401);
    expect(klingRes.headers.get('x-request-id')).toBeTruthy();
    const klingBody = (await klingRes.json()) as { code: string };
    expect(klingBody.code).toBe('AUTH_REQUIRED');
  });

  it('blocks loopback, RFC1918, cloud metadata IPs, and DNS rebinding in SSRF strict URL guard', async () => {
    const blockedTargets = [
      'http://127.0.0.1:8080/v1',
      'http://localhost:11434/v1',
      'http://169.254.169.254/latest/meta-data/',
      'https://metadata.google.internal/computeMetadata/v1/',
      'https://10.0.0.5/v1',
      'https://192.168.1.25/v1',
      'https://172.16.10.2/v1',
      'https://100.64.0.5/v1',
      'https://user:pass@api.groq.com/openai/v1',
    ];

    for (const target of blockedTargets) {
      const result = await validateProviderBaseUrlStrict(target, {
        allowLocalDev: false,
      });
      expect(result.valid, `Expected SSRF block for ${target}`).toBe(false);
    }

    const rebindingResult = await validateProviderBaseUrlStrict(
      'https://rebind.attacker.example/v1',
      {
        allowLocalDev: false,
        lookupFn: async () => [{ address: '169.254.169.254', family: 4 }],
      }
    );
    expect(rebindingResult.valid).toBe(false);

    const validResult = await validateProviderBaseUrlStrict(
      'https://api.groq.com/openai/v1/',
      {
        allowLocalDev: false,
        lookupFn: async () => [{ address: '104.18.12.34', family: 4 }],
      }
    );
    expect(validResult.valid).toBe(true);
    expect(validResult.normalizedUrl).toBe('https://api.groq.com/openai/v1');
  });

  it('configures defensive HTTP security headers in next.config.ts and nonce CSP via csp builder', async () => {
    expect(typeof nextConfig.headers).toBe('function');
    const entries = await nextConfig.headers!();
    const globalRule = entries.find((entry) => entry.source === '/(.*)');
    expect(globalRule).toBeDefined();

    const headerMap = new Map(
      (globalRule?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value])
    );

    expect(headerMap.get('x-frame-options')).toBe('DENY');
    expect(headerMap.get('x-content-type-options')).toBe('nosniff');
    expect(headerMap.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(headerMap.get('permissions-policy')).toContain('camera=()');
    // CSP is now emitted dynamically per request in src/proxy.ts rather than statically in next.config.ts
    expect(headerMap.has('content-security-policy')).toBe(false);

    const nonce = generateCspNonce();
    const prodCsp = buildContentSecurityPolicy({ nonce, isProd: true });
    expect(prodCsp).toContain("default-src 'self'");
    expect(prodCsp).toContain("frame-ancestors 'none'");
    expect(prodCsp).toContain("script-src 'self' 'unsafe-inline'");
    expect(prodCsp).not.toContain("'strict-dynamic'");
    expect(prodCsp).not.toContain("'unsafe-eval'");
  });

  it('distinguishes Looma session AUTH_REQUIRED from provider invalid API key errors', () => {
    expect(classifyStreamError('Unauthorized').kind).toBe('auth_required');
    expect(classifyStreamError('AUTH_REQUIRED: Sign in to Looma').title).toBe(
      'Sign in required'
    );
    expect(classifyStreamError('401 Invalid API key').kind).toBe('auth_invalid');
  });
});
