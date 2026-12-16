import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  DEFAULT_PROMPT_PRESETS,
  useWorkspaceStore,
} from '@/stores/useWorkspaceStore';
import { LeftRail } from '../LeftRail';

vi.mock('next/navigation', () => ({
  usePathname: () => '/workspace',
  useRouter: () => ({
    push: vi.fn(),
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
  UserButton: () => <div data-testid="clerk-user-button" />,
}));

describe('LeftRail layout, smooth animations, hover stability, and resize', () => {
  beforeEach(() => {
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    useWorkspaceStore.setState({
      activeModel: 'gemini-4-hydrogen',
      activeWorkspaceId: 'ws-general',
      activeThreadId: 't-1',
      isLeftRailCollapsed: false,
      leftRailWidthPx: 264,
      isMobileRailOpen: false,
      reducedMotionOverride: false,
      promptPresets: DEFAULT_PROMPT_PRESETS,
      threads: [
        {
          id: 't-1',
          workspaceId: 'ws-general',
          title: 'Very long thread title that should never jump horizontally on hover',
          activeModel: 'gemini-4-hydrogen',
          mode: 'chat',
          isPinned: true,
          updatedAt: new Date().toISOString(),
        },
      ],
      trashedThreads: [
        {
          thread: {
            id: 't-trash-1',
            workspaceId: 'ws-general',
            title: 'Archived Spec',
            activeModel: 'gemini-4-hydrogen',
            mode: 'chat',
            updatedAt: new Date().toISOString(),
          },
          messages: [],
          trashedAt: new Date().toISOString(),
        },
      ],
      messagesByThread: {},
      artifactsById: {},
    });
  });

  it('uses consistent inline width, overflow-hidden, will-change-[width], and respects reducedMotionOverride during collapse/expand', () => {
    const { rerender } = render(
      <TooltipProvider>
        <LeftRail />
      </TooltipProvider>
    );

    const aside = screen.getByRole('complementary', {
      name: /workspace navigation/i,
    });
    expect(aside.style.width).toBe('264px');
    expect(aside.className).toContain('overflow-hidden');
    expect(aside.className).toContain('will-change-[width]');
    expect(aside.className).toContain('transition-[width]');

    // Collapse rail -> inline width transitions cleanly to 60px (never undefined)
    fireEvent.click(screen.getByRole('button', { name: /toggle sidebar/i }));
    expect(aside.style.width).toBe('60px');
    expect(aside.className).toContain('w-[60px]');
    expect(
      screen.getByRole('button', { name: /expand sidebar/i })
    ).toBeInTheDocument();

    // Reduced motion disables width transition
    useWorkspaceStore.setState({ reducedMotionOverride: true });
    rerender(
      <TooltipProvider>
        <LeftRail />
      </TooltipProvider>
    );
    expect(aside.className).toContain('transition-none');
  });

  it('uses a fixed non-shifting trailing slot with opacity cross-fade in ThreadRow (no group-hover:hidden jitter)', () => {
    render(
      <TooltipProvider>
        <LeftRail />
      </TooltipProvider>
    );

    const trailingSlot = screen.getByTestId('thread-row-trailing-slot');
    expect(trailingSlot.className).toContain('w-9');
    expect(trailingSlot.className).toContain('shrink-0');
    // Must use opacity cross-fade, never display:none toggling
    expect(trailingSlot.innerHTML).not.toContain('group-hover:hidden');
    expect(trailingSlot.innerHTML).toContain('group-hover:opacity-0');
    expect(trailingSlot.innerHTML).toContain('group-hover:opacity-100');
  });

  it('keeps Workspaces, Threads header, Search input, and Utility Footer outside the scroll area while Threads, Trash, and Presets scroll', () => {
    render(
      <TooltipProvider>
        <LeftRail />
      </TooltipProvider>
    );

    const scrollArea = screen.getByTestId('sidebar-scroll-area');
    const wsSwitcher = screen.getByRole('button', {
      name: /workspace switcher/i,
    });
    const searchInput = screen.getByLabelText('Search threads');
    const newThreadBtn = screen.getByRole('button', { name: /new thread/i });
    const settingsLink = screen.getByRole('link', { name: /settings & byok/i });

    expect(scrollArea).not.toContainElement(newThreadBtn);
    expect(scrollArea).not.toContainElement(wsSwitcher);
    expect(scrollArea).not.toContainElement(searchInput);
    expect(scrollArea).not.toContainElement(settingsLink);

    expect(scrollArea).toContainElement(
      screen.getByText(/Very long thread title/i)
    );
    expect(scrollArea).toContainElement(screen.getByText(/Trash \(1\)/i));
    expect(scrollArea).toContainElement(screen.getByText('Prompt Presets'));
  });

  it('disables text selection and sets col-resize cursor on document.body while dragging, clamps width to [220, 380], and cleans up on pointerup/unmount', () => {
    const { unmount } = render(
      <TooltipProvider>
        <LeftRail />
      </TooltipProvider>
    );

    const aside = screen.getByRole('complementary', {
      name: /workspace navigation/i,
    });
    const separator = screen.getByRole('separator', {
      name: /resize sidebar/i,
    });

    fireEvent.pointerDown(separator, { clientX: 264 });
    expect(document.body.style.userSelect).toBe('none');
    expect(document.body.style.cursor).toBe('col-resize');
    expect(aside.className).toContain('transition-none');

    // Drag beyond max (380) -> clamped to 380
    fireEvent.pointerMove(window, { clientX: 500 });
    expect(useWorkspaceStore.getState().leftRailWidthPx).toBe(380);
    expect(aside.style.width).toBe('380px');

    // Drag below min (220) -> clamped to 220
    fireEvent.pointerMove(window, { clientX: 50 });
    expect(useWorkspaceStore.getState().leftRailWidthPx).toBe(220);
    expect(aside.style.width).toBe('220px');

    fireEvent.pointerUp(window);
    expect(document.body.style.userSelect).toBe('');
    expect(document.body.style.cursor).toBe('');

    // Start dragging again and unmount mid-drag -> still cleans up body styles
    fireEvent.pointerDown(separator, { clientX: 220 });
    expect(document.body.style.userSelect).toBe('none');
    expect(document.body.style.cursor).toBe('col-resize');
    unmount();
    expect(document.body.style.userSelect).toBe('');
    expect(document.body.style.cursor).toBe('');
  });
});
