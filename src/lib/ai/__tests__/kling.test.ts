import { beforeEach, describe, expect, it } from 'vitest';
import {
  createKlingJwt,
  pollKlingTaskStatus,
  resetMockMediaTasksForTests,
  startKlingGeneration,
} from '../kling';

describe('Kling AI Studio Client', () => {
  beforeEach(() => {
    resetMockMediaTasksForTests();
    delete process.env.KLING_ACCESS_KEY;
    delete process.env.KLING_SECRET_KEY;
  });

  it('creates a valid 3-part HS256 JWT when credentials are supplied', () => {
    const token = createKlingJwt('ak_test_123', 'sk_test_456');
    const parts = token.split('.');
    expect(parts).toHaveLength(3);
  });

  it('runs clean mock generation and async polling progression when keys are unset', async () => {
    const task = await startKlingGeneration({
      prompt: 'Futuristic neon railway switchyard',
      mediaType: 'image',
      aspectRatio: '16:9',
    });

    expect(task.source).toBe('mock');
    expect(task.status).toBe('submitted');

    const poll1 = await pollKlingTaskStatus({
      taskId: task.taskId,
      mediaType: 'image',
    });
    expect(poll1.status).toBe('processing');

    const poll2 = await pollKlingTaskStatus({
      taskId: task.taskId,
      mediaType: 'image',
    });
    expect(poll2.status).toBe('succeed');
    expect(poll2.mediaUrl).toContain('data:image/svg+xml;base64,');
  });
});
