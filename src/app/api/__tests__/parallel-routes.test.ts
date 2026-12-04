import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GET as healthGet,
} from '@/app/api/health/route';
import {
  DELETE as keysDelete,
  GET as keysGet,
  POST as keysPost,
} from '@/app/api/keys/route';
import {
  GET as threadsGet,
} from '@/app/api/threads/route';
import { POST as uploadPost } from '@/app/api/upload/route';
import {
  ensureThreadExists,
  resetMockDbForTests,
} from '@/lib/db/queries';

vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: 'user_phase0_test' }),
}));

describe('Phase 0 API parallelization, security & migration contract', () => {
  beforeEach(() => {
    resetMockDbForTests();
    vi.stubEnv('SUPABASE_MOCK_MODE', 'true');
    vi.stubEnv(
      'BYOK_ENCRYPTION_SECRET',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('encrypts BYOK keys on POST, masks keyHint on GET/POST, never returns plaintext, and invalidates cleanly', async () => {
    const rawKey = 'AIzaSyPhase0SecretKeyValue123456';
    const postRes = await keysPost(
      new Request('http://localhost/api/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'gemini', apiKey: rawKey }),
      })
    );
    expect(postRes.status).toBe(201);
    const postJson = (await postRes.json()) as {
      ok: boolean;
      key: { provider: string; keyHint: string };
    };
    expect(postJson.ok).toBe(true);
    expect(postJson.key.keyHint).toBe('...3456');
    expect(JSON.stringify(postJson)).not.toContain(rawKey);

    const getRes = await keysGet();
    expect(getRes.status).toBe(200);
    const getText = await getRes.text();
    expect(getText).toContain('...3456');
    expect(getText).not.toContain(rawKey);
    expect(getText).not.toContain('encrypted_key');

    const delRes = await keysDelete(
      new Request('http://localhost/api/keys?provider=gemini', {
        method: 'DELETE',
      })
    );
    expect(delRes.status).toBe(200);

    const afterDelGet = await keysGet();
    expect(afterDelGet.status).toBe(200);
    const afterDelJson = (await afterDelGet.json()) as {
      keys: Array<{ provider: string }>;
    };
    expect(afterDelJson.keys.some((k) => k.provider === 'gemini')).toBe(false);
  });

  it('rejects path-traversal threadId on POST /api/upload with 400', async () => {
    const fd = new FormData();
    fd.append('threadId', '../../evil');
    fd.append(
      'files',
      new File(['hello'], 'doc.txt', { type: 'text/plain' })
    );
    const req = new Request('http://localhost/api/upload', {
      method: 'POST',
    });
    Object.defineProperty(req, 'formData', {
      value: async () => fd,
    });
    const res = await uploadPost(req);
    expect(res.status).toBe(400);
  });

  it('uploads multiple document files concurrently cleanly', async () => {
    const fd = new FormData();
    fd.append(
      'files',
      new File(['hello world doc 1'], 'alpha.txt', { type: 'text/plain' })
    );
    fd.append(
      'files',
      new File(['# markdown doc 2'], 'beta.md', { type: 'text/markdown' })
    );

    const req = new Request('http://localhost/api/upload', {
      method: 'POST',
    });
    Object.defineProperty(req, 'formData', {
      value: async () => fd,
    });
    const res = await uploadPost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      attachments: Array<{ name: string; kind: string }>;
    };
    expect(json.ok).toBe(true);
    expect(json.attachments).toHaveLength(2);
    expect(json.attachments.map((a) => a.name).sort()).toEqual([
      'alpha.txt',
      'beta.md',
    ]);
  });

  it('supports cursor and limit parameters on GET /api/threads', async () => {
    const older = await ensureThreadExists({
      threadId: 't-older',
      userId: 'user_phase0_test',
      activeModel: 'gemini-4-hydrogen',
      title: 'Older Thread',
    });
    await new Promise((r) => setTimeout(r, 15));
    const newer = await ensureThreadExists({
      threadId: 't-newer',
      userId: 'user_phase0_test',
      activeModel: 'gemini-4-hydrogen',
      title: 'Newer Thread',
    });

    const res = await threadsGet(
      new Request(
        `http://localhost/api/threads?limit=5&cursor=${encodeURIComponent(newer.updated_at)}`
      )
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      threads: Array<{ id: string; title: string }>;
    };
    expect(json.threads.map((t) => t.id)).toEqual([older.id]);
  });

  it('reports clerk-live in /api/health when pk_live_ is configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', 'pk_live_example_123456');
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_live_example_123456');

    const res = await healthGet();
    const json = (await res.json()) as {
      auth: { configured: boolean; mode: string; label?: string };
    };
    expect(json.auth.configured).toBe(true);
    expect(json.auth.mode).toBe('clerk-live');
  });

  it('ships idempotent 0006_roadmap_10_10_core.sql preserving 0005 with strict RLS & indexes', () => {
    const migDir = path.join(process.cwd(), 'supabase/migrations');
    expect(fs.existsSync(path.join(migDir, '0005_context_params.sql'))).toBe(true);

    const sqlPath = path.join(migDir, '0006_roadmap_10_10_core.sql');
    expect(fs.existsSync(sqlPath)).toBe(true);
    const sql = fs.readFileSync(sqlPath, 'utf8');

    for (const token of [
      'ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ',
      'ADD COLUMN IF NOT EXISTS system_prompt TEXT',
      'ADD COLUMN IF NOT EXISTS pinned_context JSONB',
      'ADD COLUMN IF NOT EXISTS share_token TEXT',
      'ADD COLUMN IF NOT EXISTS parent_message_id UUID',
      'ADD COLUMN IF NOT EXISTS branch_index INT',
      'ADD COLUMN IF NOT EXISTS reasoning_text TEXT',
      'CREATE TABLE IF NOT EXISTS public.arena_evals',
      'CREATE TABLE IF NOT EXISTS public.routing_logs',
      'CREATE TABLE IF NOT EXISTS public.studio_jobs',
      'ENABLE ROW LEVEL SECURITY',
      'public.requesting_user_id()',
      "NULLIF(auth.jwt() ->> 'sub', '')",
      'TO authenticated',
      'idx_threads_user_workspace_updated',
      'idx_messages_thread_created',
      'idx_routing_logs_user_created',
    ]) {
      expect(sql).toContain(token);
    }
  });
});
