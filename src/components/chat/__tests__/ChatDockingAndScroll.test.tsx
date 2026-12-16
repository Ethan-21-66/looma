import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WorkspaceHomePage from '@/app/(workspace)/workspace/page';
import { ThreadStage } from '@/components/chat/ThreadStage';
import { WorkspaceShell } from '@/components/shell/WorkspaceShell';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedMessage } from '@/types/ai';

let mockedPathname = '/c/thread-scroll-1';

vi.mock('next/navigation', () => ({
  usePathname: () => mockedPathname,
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({
    theme: 'dark',
    resolvedTheme: 'dark',
    setTheme: vi.fn(),
  }),
}));

vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({
    isLoaded: true,
    isSignedIn: true,
    user: {
      fullName: 'Ada Lovelace',
      firstName: 'Ada',
      username: 'ada',
      primaryEmailAddress: { emailAddress: 'ada@looma.dev' },
    },
  }),
  Show: ({
    when,
    children,
  }: {
    when: string;
    children: React.ReactNode;
  }) => (when === 'signed-in' ? <>{children}</> : null),
  SignInButton: ({ children }: { children?: React.ReactNode }) => (
    <>{children ?? <button type="button">Sign in</button>}</>
  ),
  SignUpButton: ({ children }: { children?: React.ReactNode }) => (
    <>{children ?? <button type="button">Sign up</button>}</>
  ),
  UserButton: () => <div data-testid="clerk-user-button" />,
}));

function makeMessage(
  id: string,
  role: 'user' | 'assistant',
  content: string,
  threadId = 'thread-scroll-1'
): UnifiedMessage {
  return {
    id,
    threadId,
    role,
    content,
    attachments: [],
    citations: [],
    modelId: role === 'assistant' ? 'gemini-4-hydrogen' : null,
    createdAt: '2026-12-16T10:00:00.000Z',
  };
}

function mockScrollMetrics(
  el: HTMLElement,
  metrics: { scrollHeight: number; clientHeight: number; scrollTop?: number }
) {
  let scrollHeight = metrics.scrollHeight;
  let clientHeight = metrics.clientHeight;
  let scrollTop = metrics.scrollTop ?? 0;

  Object.defineProperty(el, 'scrollHeight', {
    configurable: true,
    get: () => scrollHeight,
    set: (v: number) => {
      scrollHeight = v;
    },
  });
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    get: () => clientHeight,
    set: (v: number) => {
      clientHeight = v;
    },
  });
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (v: number) => {
      const maxTop = Math.max(0, scrollHeight - clientHeight);
      scrollTop = Math.max(0, Math.min(v, maxTop));
    },
  });

  const scrollToSpy = vi.fn(
    (options?: ScrollToOptions | number, y?: number) => {
      if (typeof options === 'number') {
        el.scrollTop = y ?? 0;
      } else if (options && typeof options.top === 'number') {
        el.scrollTop = options.top;
      }
    }
  );
  Object.defineProperty(el, 'scrollTo', {
    configurable: true,
    value: scrollToSpy,
  });

  return {
    setScrollHeight: (next: number) => {
      scrollHeight = next;
    },
    setScrollTopRaw: (next: number) => {
      scrollTop = next;
    },
    scrollToSpy,
  };
}

describe('Chat Docking & Auto-Scroll Architecture', () => {
  let resizeObservers: Array<{
    callback: ResizeObserverCallback;
    targets: Set<Element>;
  }> = [];
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    mockedPathname = '/c/thread-scroll-1';
    resizeObservers = [];

    class MockResizeObserver {
      private record: {
        callback: ResizeObserverCallback;
        targets: Set<Element>;
      };

      constructor(callback: ResizeObserverCallback) {
        this.record = { callback, targets: new Set() };
        resizeObservers.push(this.record);
      }

      observe(target: Element) {
        this.record.targets.add(target);
      }

      unobserve(target: Element) {
        this.record.targets.delete(target);
      }

      disconnect() {
        this.record.targets.clear();
      }
    }

    globalThis.ResizeObserver =
      MockResizeObserver as unknown as typeof ResizeObserver;

    useWorkspaceStore.setState({
      activeModel: 'gemini-4-hydrogen',
      compareModels: ['gemini-4-hydrogen', 'claude-sonnet-5-5'],
      mode: 'chat',
      isLeftRailCollapsed: false,
      isCanvasOpen: false,
      tavilyEnabled: false,
      activeWorkspaceId: 'ws-general',
      activeThreadId: 'thread-scroll-1',
      streamingThreadId: null,
      threads: [
        {
          id: 'thread-scroll-1',
          workspaceId: 'ws-general',
          title: 'Scroll Test Thread',
          activeModel: 'gemini-4-hydrogen',
          mode: 'chat',
          updatedAt: '2026-12-16T10:00:00.000Z',
        },
      ],
      messagesByThread: {
        'thread-scroll-1': [
          makeMessage('m-1', 'user', 'First prompt'),
          makeMessage('m-2', 'assistant', 'First reply'),
          makeMessage('m-3', 'user', 'Second prompt'),
          makeMessage('m-4', 'assistant', 'Second reply'),
        ],
      },
      drafts: {},
      hydrateThreadMessages: vi.fn().mockResolvedValue(undefined),
    });
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it('locks <main> to overflow-hidden on chat routes and keeps overflow-y-auto on non-chat routes', () => {
    mockedPathname = '/c/thread-scroll-1';
    const { rerender } = render(
      <WorkspaceShell>
        <div>Chat Stage</div>
      </WorkspaceShell>
    );

    const main = document.getElementById('main-content');
    expect(main).toBeInTheDocument();
    expect(main?.className).toContain('overflow-hidden');
    expect(main?.className).not.toContain('overflow-y-auto');
    expect(main?.parentElement?.className).toContain('min-h-0');
    expect(main?.parentElement?.parentElement?.className).toContain(
      'h-[100dvh]'
    );
    expect(main?.parentElement?.parentElement?.className).not.toContain(
      'h-screen'
    );

    mockedPathname = '/workspace';
    rerender(
      <WorkspaceShell>
        <div>Workspace Home</div>
      </WorkspaceShell>
    );
    expect(main?.className).toContain('overflow-hidden');
    expect(main?.className).not.toContain('overflow-y-auto');

    mockedPathname = '/settings';
    rerender(
      <WorkspaceShell>
        <div>Settings Page</div>
      </WorkspaceShell>
    );
    expect(main?.className).toContain('overflow-y-auto');
  });

  it('renders ThreadStage as a 2-part flex column with composer docked outside the scroll pane', () => {
    render(<ThreadStage threadId="thread-scroll-1" />);

    const scrollPane = screen.getByTestId('thread-scroll-container');
    const composerDock = screen.getByTestId('composer-dock');
    const composerTextarea = screen.getByLabelText(/prompt composer/i);

    expect(scrollPane.className).toContain('min-h-0');
    expect(scrollPane.className).toContain('flex-1');
    expect(scrollPane.className).toContain('overflow-y-auto');
    expect(scrollPane.className).toContain('overscroll-y-contain');

    expect(composerDock.className).toContain('shrink-0');
    expect(composerDock.className).toContain('border-t');
    expect(composerDock.className).toContain('backdrop-blur-md');
    expect(composerDock.className).not.toContain('sticky');
    expect(composerDock).toContainElement(composerTextarea);
    expect(scrollPane).not.toContainElement(composerDock);
  });

  it('keeps following streaming tokens via ResizeObserver without flashing Jump to latest on message append or stream completion', () => {
    render(<ThreadStage threadId="thread-scroll-1" />);
    const scrollPane = screen.getByTestId('thread-scroll-container');
    const metrics = mockScrollMetrics(scrollPane, {
      scrollHeight: 1600,
      clientHeight: 600,
      scrollTop: 1000,
    });

    // Simulate sending message #5 and starting stream (scrollHeight grows by 300px before scroll)
    act(() => {
      metrics.setScrollHeight(1900);
      useWorkspaceStore.setState({
        streamingThreadId: 'thread-scroll-1',
        messagesByThread: {
          'thread-scroll-1': [
            ...useWorkspaceStore.getState().messagesByThread['thread-scroll-1'],
            makeMessage('m-5', 'user', 'Third prompt'),
            makeMessage('m-6', 'assistant', ''),
          ],
        },
      });
    });

    expect(scrollPane.scrollTop).toBe(1300);
    expect(
      screen.queryByRole('button', { name: /jump to latest/i })
    ).not.toBeInTheDocument();

    // Simulate ~30fps streaming tokens expanding scrollHeight via ResizeObserver
    act(() => {
      metrics.setScrollHeight(2400);
      for (const ro of resizeObservers) {
        if (ro.targets.size > 0) {
          ro.callback([], {} as ResizeObserver);
        }
      }
    });

    expect(scrollPane.scrollTop).toBe(1800);
    expect(
      screen.queryByRole('button', { name: /jump to latest/i })
    ).not.toBeInTheDocument();

    // Simulate stream completion committing final long response (>120px taller)
    act(() => {
      metrics.setScrollHeight(2700);
      useWorkspaceStore.setState({
        streamingThreadId: null,
        messagesByThread: {
          'thread-scroll-1': useWorkspaceStore
            .getState()
            .messagesByThread['thread-scroll-1'].map((m) =>
              m.id === 'm-6'
                ? { ...m, content: 'Final long streamed response content' }
                : m
            ),
        },
      });
    });

    expect(scrollPane.scrollTop).toBe(2100);
    expect(
      screen.queryByRole('button', { name: /jump to latest/i })
    ).not.toBeInTheDocument();
  });

  it('pauses auto-scroll when user scrolls up > 120px mid-stream, anchors Jump to latest outside scroll pane, and smoothly resumes on click without flashing', () => {
    render(<ThreadStage threadId="thread-scroll-1" />);
    const scrollPane = screen.getByTestId('thread-scroll-container');
    const metrics = mockScrollMetrics(scrollPane, {
      scrollHeight: 2000,
      clientHeight: 600,
      scrollTop: 1400,
    });

    // Start streaming so scrollTop is pinned at bottom (1400)
    act(() => {
      useWorkspaceStore.setState({ streamingThreadId: 'thread-scroll-1' });
    });
    expect(scrollPane.scrollTop).toBe(1400);

    // User intentionally scrolls UP 400px (> 120px from bottom)
    act(() => {
      scrollPane.scrollTop = 1000;
      fireEvent.scroll(scrollPane);
    });

    const jumpBtn = screen.getByRole('button', { name: /jump to latest/i });
    expect(jumpBtn).toBeInTheDocument();
    // Anchored cleanly outside the scrolling pane (above the pinned composer dock)
    expect(scrollPane).not.toContainElement(jumpBtn);

    // Streaming continues expanding content -> must NOT fight user or pull scrollTop down
    act(() => {
      metrics.setScrollHeight(2600);
      for (const ro of resizeObservers) {
        if (ro.targets.size > 0) {
          ro.callback([], {} as ResizeObserver);
        }
      }
    });
    expect(scrollPane.scrollTop).toBe(1000);

    // Override scrollTo to simulate intermediate smooth-scroll frame (still > 120px from bottom)
    const smoothScrollSpy = vi.fn(() => {
      // Smooth scroll starts moving downward from 1000 -> 1300 (still 700px away from 2000)
      scrollPane.scrollTop = 1300;
      fireEvent.scroll(scrollPane);
    });
    Object.defineProperty(scrollPane, 'scrollTo', {
      configurable: true,
      value: smoothScrollSpy,
    });

    // Click Jump to latest -> hides immediately and must NOT flash back on during downward smooth scroll
    fireEvent.click(jumpBtn);
    expect(smoothScrollSpy).toHaveBeenCalledWith({
      top: 2600,
      behavior: 'smooth',
    });
    expect(
      screen.queryByRole('button', { name: /jump to latest/i })
    ).not.toBeInTheDocument();

    // Smooth scroll reaches bottom -> subsequent streaming resumes auto-following
    act(() => {
      scrollPane.scrollTop = 2000;
      fireEvent.scroll(scrollPane);
    });
    act(() => {
      metrics.setScrollHeight(2900);
      for (const ro of resizeObservers) {
        if (ro.targets.size > 0) {
          ro.callback([], {} as ResizeObserver);
        }
      }
    });
    expect(scrollPane.scrollTop).toBe(2300);
  });

  it('re-pins and hides Jump to latest immediately when a new stream starts while scrolled up', () => {
    render(<ThreadStage threadId="thread-scroll-1" />);
    const scrollPane = screen.getByTestId('thread-scroll-container');
    const metrics = mockScrollMetrics(scrollPane, {
      scrollHeight: 2000,
      clientHeight: 600,
      scrollTop: 1400,
    });

    // Establish initial bottom baseline then scroll up > 120px
    act(() => {
      scrollPane.scrollTop = 1400;
      fireEvent.scroll(scrollPane);
    });
    act(() => {
      scrollPane.scrollTop = 600;
      fireEvent.scroll(scrollPane);
    });
    expect(
      screen.getByRole('button', { name: /jump to latest/i })
    ).toBeInTheDocument();

    // User sends another prompt -> new stream starts
    act(() => {
      metrics.setScrollHeight(2400);
      useWorkspaceStore.setState({
        streamingThreadId: 'thread-scroll-1',
        messagesByThread: {
          'thread-scroll-1': [
            ...useWorkspaceStore.getState().messagesByThread['thread-scroll-1'],
            makeMessage('m-7', 'user', 'Follow-up prompt'),
            makeMessage('m-8', 'assistant', ''),
          ],
        },
      });
    });

    expect(scrollPane.scrollTop).toBe(1800);
    expect(
      screen.queryByRole('button', { name: /jump to latest/i })
    ).not.toBeInTheDocument();
  });

  it('keeps empty-state WorkspaceHomePage centered with composer docked cleanly at the bottom', () => {
    mockedPathname = '/workspace';
    useWorkspaceStore.setState({ hasCompletedOnboarding: true });
    render(<WorkspaceHomePage />);

    const composerDock = screen.getByTestId('composer-dock');
    const composerTextarea = screen.getByLabelText(/prompt composer/i);
    expect(composerDock.className).toContain('shrink-0');
    expect(composerDock.className).toContain('border-t');
    expect(composerDock.className).toContain('backdrop-blur-md');
    expect(composerDock.className).not.toContain('sticky');
    expect(composerDock).toContainElement(composerTextarea);
    expect(screen.getByText(/How can Looma help\?/i)).toBeInTheDocument();
    expect(screen.queryByTestId('composer-token-meter')).not.toBeInTheDocument();
  });
});
