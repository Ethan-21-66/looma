import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetMockDbForTests } from '@/lib/db/queries';
import { resetRateLimiterForTests } from '@/lib/security/rate-limit';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import { GET as listJobsGet, POST as createJobPost } from '../jobs/route';
import {
  DELETE as cancelJobDelete,
  GET as pollJobGet,
  PATCH as patchJobRoute,
} from '../jobs/[id]/route';

describe('Async Studio Queue (/api/studio/jobs & /api/studio/jobs/[id])', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDbForTests();
    resetRateLimiterForTests();
    vi.stubEnv('SUPABASE_MOCK_MODE', 'true');
    vi.stubEnv('KLING_ACCESS_KEY', '');
    vi.stubEnv('KLING_SECRET_KEY', '');
    mockAuth.mockResolvedValue({ userId: 'studio-user-1' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('requires Kling key or explicit demoPreviewMode before queueing Studio jobs', async () => {
    const denied = await createJobPost(
      new Request('http://localhost/api/studio/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Neon architectural rain',
          mediaType: 'image',
          aspectRatio: '16:9',
          demoPreviewMode: false,
        }),
      })
    );
    expect(denied.status).toBe(400);
    const body = (await denied.json()) as { code?: string };
    expect(body.code).toBe('MISSING_API_KEY');
  });

  it('persists queued/running/done lifecycle in studio_jobs and supports cancel + retry in Demo Preview Mode', async () => {
    const createRes = await createJobPost(
      new Request('http://localhost/api/studio/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Volumetric basalt canyon at dawn',
          mediaType: 'video',
          mode: 'i2v',
          aspectRatio: '16:9',
          duration: '5',
          resolution: '1080p',
          cameraMotion: 'orbit',
          demoPreviewMode: true,
        }),
      })
    );

    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      job: {
        id: string;
        status: string;
        provider: string;
        mode: string;
        progress: number;
      };
    };
    expect(created.job.id).toBeTruthy();
    expect(created.job.mode).toBe('i2v');
    expect(created.job.status).toMatch(/queued|running/);

    const listRes = await listJobsGet();
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as {
      jobs: Array<{ id: string }>;
    };
    expect(listed.jobs.some((j) => j.id === created.job.id)).toBe(true);

    const cancelRes = await cancelJobDelete(
      new Request(`http://localhost/api/studio/jobs/${created.job.id}`, {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ id: created.job.id }) }
    );
    expect(cancelRes.status).toBe(200);
    const cancelled = (await cancelRes.json()) as {
      job: { status: string };
    };
    expect(cancelled.job.status).toBe('cancelled');

    const retryRes = await patchJobRoute(
      new Request(`http://localhost/api/studio/jobs/${created.job.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'retry', demoPreviewMode: true }),
      }),
      { params: Promise.resolve({ id: created.job.id }) }
    );
    expect(retryRes.status).toBe(200);
    const retried = (await retryRes.json()) as {
      job: { status: string; progress: number };
    };
    expect(retried.job.status).toMatch(/queued|running/);

    const pollRes = await pollJobGet(
      new Request(`http://localhost/api/studio/jobs/${created.job.id}`),
      { params: Promise.resolve({ id: created.job.id }) }
    );
    expect(pollRes.status).toBe(200);
    const polled = (await pollRes.json()) as {
      job: { id: string; status: string };
    };
    expect(polled.job.id).toBe(created.job.id);
  });
});
