import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSandboxedSrcDoc } from '@/lib/security/sanitize';
import { resetMockDbForTests } from '@/lib/db/queries';
import { resetRateLimiterForTests } from '@/lib/security/rate-limit';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import {
  resolveKlingStatusEndpoint,
  verifyKlingWebhookSignature,
} from '@/lib/ai/kling';
import { getPdfExtractionLimits } from '@/lib/ai/rag';
import { GET as getArtifacts, PATCH as patchArtifacts, POST as postArtifacts } from '@/app/api/artifacts/route';
import { POST as chatPost } from '@/app/api/chat/route';
import { POST as postStudioJob } from '@/app/api/studio/jobs/route';
import { PATCH as patchStudioJobById } from '@/app/api/studio/jobs/[id]/route';
import { POST as klingWebhookPost } from '@/app/api/studio/webhooks/kling/route';
import { POST as studioReaperPost } from '@/app/api/studio/reaper/route';
import {
  DELETE as deleteThreads,
  GET as getThreads,
  PATCH as patchThreads,
  POST as postDuplicateThread,
} from '@/app/api/threads/route';
import { createStudioJob, updateStudioJob } from '@/lib/db/queries';

describe('Phase 4: RAG Limits, Artifact Persistence/Sharing, Thread Integrity & Kling Fixes', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockReset();
    resetMockDbForTests();
    resetRateLimiterForTests();
    process.env = {
      ...originalEnv,
      SUPABASE_MOCK_MODE: 'true',
      KLING_WEBHOOK_SECRET: 'test-kling-webhook-secret',
    };
    mockAuth.mockResolvedValue({ userId: 'user-phase4-test' });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('enforces configurable PDF extraction page & char limits and eliminates empty catch blocks in sanitize bridge', () => {
    process.env.LOOMA_MAX_PDF_PAGES = '25';
    process.env.LOOMA_MAX_PDF_EXTRACTED_CHARS = '12000';
    const limits = getPdfExtractionLimits();
    expect(limits).toEqual({ maxPages: 25, maxChars: 12000 });

    const html = buildSandboxedSrcDoc('<div>Hello</div>', { inspectMode: true });
    expect(html).not.toContain('catch(_) {}');
    expect(html).toContain('Canvas bridge init fallback');
  });

  it('persists artifacts, versions, and server-backed share tokens via /api/artifacts', async () => {
    const createRes = await postArtifacts(
      new Request('http://localhost:3000/api/artifacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'art-phase4-1',
          threadId: 'thread-phase4-1',
          title: 'Dashboard Card',
          artifactType: 'html',
          language: 'html',
          content: '<h1>v1</h1>',
          promptNote: 'Initial build',
          versionNumber: 1,
        }),
      })
    );
    expect(createRes.status).toBe(200);

    const v2Res = await postArtifacts(
      new Request('http://localhost:3000/api/artifacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'art-phase4-1',
          threadId: 'thread-phase4-1',
          title: 'Dashboard Card',
          artifactType: 'html',
          language: 'html',
          content: '<h1>v2 updated</h1>',
          promptNote: 'Refine layout',
          versionNumber: 2,
        }),
      })
    );
    expect(v2Res.status).toBe(200);
    const v2Json = (await v2Res.json()) as {
      artifact: { currentVersion: number; versions: unknown[]; content: string };
    };
    expect(v2Json.artifact.currentVersion).toBe(2);
    expect(v2Json.artifact.versions).toHaveLength(2);

    const listRes = await getArtifacts(
      new Request('http://localhost:3000/api/artifacts?threadId=thread-phase4-1')
    );
    const listJson = (await listRes.json()) as {
      artifacts: Array<{ id: string; content: string }>;
    };
    expect(listJson.artifacts).toHaveLength(1);
    expect(listJson.artifacts[0].content).toBe('<h1>v2 updated</h1>');

    const sharePatch = await patchArtifacts(
      new Request('http://localhost:3000/api/artifacts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ artifactId: 'art-phase4-1', shareEnabled: true }),
      })
    );
    const sharePatchJson = (await sharePatch.json()) as {
      shareToken: string;
    };
    expect(sharePatchJson.shareToken).toBeTruthy();

    // Public anonymous fetch via shareToken hides private threadId without consuming auth()
    const sharedGet = await getArtifacts(
      new Request(
        `http://localhost:3000/api/artifacts?shareToken=${sharePatchJson.shareToken}`
      )
    );
    expect(sharedGet.status).toBe(200);
    const sharedJson = (await sharedGet.json()) as {
      artifact: { title: string; threadId: string; content: string };
    };
    expect(sharedJson.artifact.title).toBe('Dashboard Card');
    expect(sharedJson.artifact.threadId).toBe('shared');
    expect(sharedJson.artifact.content).toBe('<h1>v2 updated</h1>');
  });

  it('persists thread systemPrompt/pinnedContext, duplicates threads, empties trash, guards clientMessageId double-submit, and emits byte-0 resolving keySource', async () => {
    const firstChat = await chatPost(
      new Request('http://localhost:3000/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: 'thread-p4-idemp',
          clientMessageId: 'client-msg-abc-1',
          modelId: 'gemini-4-carbon',
          demoPreviewMode: true,
          messages: [{ role: 'user', content: 'Explain CRDTs concisely' }],
        }),
      })
    );
    expect(firstChat.status).toBe(200);
    const sseText = await firstChat.text();
    const events = sseText
      .split('\n\n')
      .filter((f) => f.startsWith('data: '))
      .map((f) => JSON.parse(f.slice(6)));
    const metaFrames = events.filter((e) => e.type === 'meta');
    expect(metaFrames[0]?.keySource).toBe('resolving');
    expect(metaFrames[1]?.keySource).toBe('mock');

    // Double-submit with same clientMessageId returns 409 immediately
    const duplicateChat = await chatPost(
      new Request('http://localhost:3000/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: 'thread-p4-idemp',
          clientMessageId: 'client-msg-abc-1',
          modelId: 'gemini-4-carbon',
          demoPreviewMode: true,
          messages: [{ role: 'user', content: 'Explain CRDTs concisely' }],
        }),
      })
    );
    expect(duplicateChat.status).toBe(409);

    // Update systemPrompt and pinnedContext
    const patchRes = await patchThreads(
      new Request('http://localhost:3000/api/threads', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'thread-p4-idemp',
          systemPrompt: 'Always reply in bullet points',
          pinnedContext: [
            { id: 'pin-1', title: 'Target Stack', content: 'Next.js 16 + Postgres' },
          ],
        }),
      })
    );
    expect(patchRes.status).toBe(200);
    const patchedJson = (await patchRes.json()) as {
      thread: { system_prompt: string; pinned_context: Array<{ title: string }> };
    };
    expect(patchedJson.thread.system_prompt).toBe('Always reply in bullet points');
    expect(patchedJson.thread.pinned_context).toHaveLength(1);

    // Duplicate thread server-side
    const dupRes = await postDuplicateThread(
      new Request('http://localhost:3000/api/threads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceThreadId: 'thread-p4-idemp',
          newThreadId: 'thread-p4-copy',
        }),
      })
    );
    expect(dupRes.status).toBe(201);

    // Soft-delete copy, then empty trash
    await deleteThreads(
      new Request('http://localhost:3000/api/threads?id=thread-p4-copy', {
        method: 'DELETE',
      })
    );
    const emptyRes = await deleteThreads(
      new Request('http://localhost:3000/api/threads?emptyTrash=true', {
        method: 'DELETE',
      })
    );
    const emptyJson = (await emptyRes.json()) as { emptyTrash: boolean; removed: number };
    expect(emptyJson.emptyTrash).toBe(true);
    expect(emptyJson.removed).toBe(1);

    const threadsListRes = await getThreads(
      new Request('http://localhost:3000/api/threads')
    );
    const threadsList = (await threadsListRes.json()) as {
      threads: Array<{ id: string }>;
    };
    expect(threadsList.threads.some((t) => t.id === 'thread-p4-copy')).toBe(false);
  });

  it('routes Kling image2video vs text2video correctly, deduplicates Studio jobs, verifies webhooks, and reaps stuck jobs', async () => {
    expect(
      resolveKlingStatusEndpoint({
        taskId: 'k-1',
        mediaType: 'video',
        mode: 'i2v',
        hasSourceImage: true,
      })
    ).toBe('https://api.klingai.com/v1/videos/image2video/k-1');

    expect(
      resolveKlingStatusEndpoint({
        taskId: 'k-2',
        mediaType: 'video',
        mode: 'i2v',
        hasSourceImage: false,
      })
    ).toBe('https://api.klingai.com/v1/videos/text2video/k-2');

    // Idempotent Studio creation
    const job1Res = await postStudioJob(
      new Request('http://localhost:3000/api/studio/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Volcanic basalt monolith at dusk',
          mediaType: 'image',
          idempotencyKey: 'studio-idem-key-1',
          demoPreviewMode: true,
        }),
      })
    );
    expect(job1Res.status).toBe(201);
    const job1Json = (await job1Res.json()) as { job: { id: string } };

    const job2Res = await postStudioJob(
      new Request('http://localhost:3000/api/studio/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Volcanic basalt monolith at dusk',
          mediaType: 'image',
          idempotencyKey: 'studio-idem-key-1',
          demoPreviewMode: true,
        }),
      })
    );
    expect(job2Res.status).toBe(200);
    const job2Json = (await job2Res.json()) as {
      job: { id: string };
      deduplicated?: boolean;
    };
    expect(job2Json.deduplicated).toBe(true);
    expect(job2Json.job.id).toBe(job1Json.job.id);

    // Toggle favorite
    const favRes = await patchStudioJobById(
      new Request(`http://localhost:3000/api/studio/jobs/${job1Json.job.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'favorite', isFavorite: true }),
      }),
      { params: Promise.resolve({ id: job1Json.job.id }) }
    );
    const favJson = (await favRes.json()) as { job: { is_favorite?: boolean } };
    expect(favJson.job.is_favorite).toBe(true);

    // Webhook signature verification & update
    const webhookBody = JSON.stringify({
      task_id: job1Json.job.id,
      task_status: 'succeed',
      task_result: { images: [{ url: 'data:image/png;base64,iVBOR' }] },
    });
    const badWebhook = await klingWebhookPost(
      new Request('http://localhost:3000/api/studio/webhooks/kling', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-kling-signature': 'deadbeef',
        },
        body: webhookBody,
      })
    );
    expect(badWebhook.status).toBe(401);

    const validSig = createHmac('sha256', 'test-kling-webhook-secret')
      .update(webhookBody, 'utf8')
      .digest('hex');
    expect(
      verifyKlingWebhookSignature({
        rawBody: webhookBody,
        signatureHeader: `sha256=${validSig}`,
        secretKey: 'test-kling-webhook-secret',
      })
    ).toBe(true);

    const goodWebhook = await klingWebhookPost(
      new Request('http://localhost:3000/api/studio/webhooks/kling', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-kling-signature': validSig,
        },
        body: webhookBody,
      })
    );
    expect(goodWebhook.status).toBe(200);
    const goodWebhookJson = (await goodWebhook.json()) as { status: string };
    expect(goodWebhookJson.status).toBe('done');

    // Reaper marks old stuck jobs as failed
    const stuckJob = await createStudioJob({
      userId: 'user-phase4-test',
      mode: 'i2v',
      prompt: 'Stuck render',
      status: 'running',
      progress: 40,
    });
    // Backdate updated_at directly by mutating row in mock db through update or direct ref
    const updatedStuck = await updateStudioJob({
      userId: 'user-phase4-test',
      jobId: stuckJob.id,
      status: 'running',
    });
    if (updatedStuck) {
      updatedStuck.updated_at = new Date(Date.now() - 45 * 60_000).toISOString();
    }

    const reaperRes = await studioReaperPost(
      new Request('http://localhost:3000/api/studio/reaper?staleMinutes=30', {
        method: 'POST',
      })
    );
    expect(reaperRes.status).toBe(200);
    const reaperJson = (await reaperRes.json()) as { reapedCount: number };
    expect(reaperJson.reapedCount).toBe(1);
  });
});
