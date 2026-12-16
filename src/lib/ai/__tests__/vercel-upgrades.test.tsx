import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasEditor } from '@/components/canvas/CanvasEditor';
import { ExportMenu } from '@/components/canvas/ExportMenu';
import { getMockDbSnapshot, resetMockDbForTests } from '@/lib/db/queries';
import { resetRateLimiterForTests } from '@/lib/security/rate-limit';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import { POST as chatPost } from '@/app/api/chat/route';
import { POST as comparePost } from '@/app/api/compare/route';
import { POST as uploadPost } from '@/app/api/upload/route';

async function readSse(res: Response) {
  const text = await res.text();
  return text
    .split('\n\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.replace(/^data: /, '')));
}

describe('Vercel production & UI/UX upgrades', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDbForTests();
    resetRateLimiterForTests();
    vi.stubEnv('SUPABASE_MOCK_MODE', 'true');
    mockAuth.mockResolvedValue({ userId: 'user-upgrade-test' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('supports JSON signed upload preparation on POST /api/upload', async () => {
    const req = new Request('http://localhost:3000/api/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'sign',
        threadId: 'thread-sign-1',
        files: [{ name: 'spec.pdf', type: 'application/pdf', size: 6_000_000 }],
      }),
    });
    const res = await uploadPost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      targets: Array<{ storagePath: string; kind: string }>;
    };
    expect(json.ok).toBe(true);
    expect(json.targets[0]?.kind).toBe('document');
    expect(json.targets[0]?.storagePath).toContain('thread-sign-1');
  });

  it('skips Postgres message persistence in POST /api/chat when privacyMode is enabled', async () => {
    const { updateUserProfilePreferences } = await import('@/lib/db/queries');
    await updateUserProfilePreferences({
      userId: 'user-upgrade-test',
      privacyMode: true,
    });

    const req = new Request('http://localhost:3000/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        threadId: 'thread-priv-1',
        modelId: 'gemini-4-hydrogen',
        messages: [{ role: 'user', content: 'Keep this off the record' }],
      }),
    });
    const res = await chatPost(req);
    expect(res.status).toBe(200);
    const events = await readSse(res);
    expect(events.some((e) => e.type === 'done')).toBe(true);

    const snapshot = getMockDbSnapshot();
    expect(snapshot.messages.filter((m) => m.thread_id === 'thread-priv-1')).toHaveLength(0);
  });

  it('streams Compare synthesis over SSE when stream: true is requested', async () => {
    const req = new Request('http://localhost:3000/api/compare', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        threadId: 'thread-synth-sse',
        compareGroupId: 'grp-sse',
        synthesize: true,
        stream: true,
        columnResponses: [
          { modelId: 'gemini-4-hydrogen', content: 'Answer A' },
          { modelId: 'openai/gpt-oss-120b', content: 'Answer B' },
        ],
      }),
    });
    const res = await comparePost(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const events = await readSse(res);
    expect(events[0]?.type).toBe('synthesize-meta');
    expect(events.some((e) => e.type === 'synthesize-delta')).toBe(true);
    expect(events[events.length - 1]?.type).toBe('synthesize-done');
  });

  it('debounces CanvasEditor inline edits so keystrokes do not create snapshot storms', () => {
    useWorkspaceStore.setState({
      artifactsById: {},
      activeArtifactId: null,
      isCanvasOpen: false,
    });
    const id = useWorkspaceStore.getState().openOrCreateArtifact({
      threadId: 'canvas',
      title: 'Debounced Widget',
      artifactType: 'code',
      language: 'ts',
      content: 'const a = 1;',
    });
    const artifact = useWorkspaceStore.getState().artifactsById[id];

    render(<CanvasEditor artifact={artifact} />);
    const textarea = screen.getByLabelText('Artifact source editor');

    fireEvent.change(textarea, { target: { value: 'const a = 12;' } });
    fireEvent.change(textarea, { target: { value: 'const a = 123;' } });
    // Still at version 1 while typing before blur/debounce
    expect(useWorkspaceStore.getState().artifactsById[id].currentVersion).toBe(1);

    fireEvent.blur(textarea);
    expect(useWorkspaceStore.getState().artifactsById[id].currentVersion).toBe(2);
    expect(useWorkspaceStore.getState().artifactsById[id].content).toBe('const a = 123;');
  });

  it('prints HTML artifacts inside a sandboxed iframe rather than same-origin popup document.write', () => {
    useWorkspaceStore.setState({
      artifactsById: {},
      activeArtifactId: null,
      isCanvasOpen: false,
    });
    const id = useWorkspaceStore.getState().openOrCreateArtifact({
      threadId: 'canvas',
      title: 'XSS Print Guard',
      artifactType: 'html',
      language: 'html',
      content: '<div>Safe Preview</div><script>window.__xss = true;</script>',
    });
    const artifact = useWorkspaceStore.getState().artifactsById[id];
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    render(<ExportMenu artifact={artifact} />);
    fireEvent.click(screen.getByRole('button', { name: /export artifact/i }));
    fireEvent.click(screen.getByText(/Print \/ Save PDF/i));

    expect(openSpy).not.toHaveBeenCalled();
    const iframe = document.querySelector('iframe[title="Print XSS Print Guard"]');
    expect(iframe).toBeTruthy();
    expect(iframe?.getAttribute('sandbox')).toBe('allow-modals');
    iframe?.remove();
    openSpy.mockRestore();
  });
});
