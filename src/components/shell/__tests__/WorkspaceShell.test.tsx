import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { WorkspaceShell } from '../WorkspaceShell';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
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
  Show: ({
    when,
    children,
  }: {
    when: string;
    children: React.ReactNode;
  }) => (when === 'signed-out' ? <>{children}</> : null),
  SignInButton: ({ children }: { children?: React.ReactNode }) => (
    <>{children ?? <button type="button">Sign in</button>}</>
  ),
  SignUpButton: ({ children }: { children?: React.ReactNode }) => (
    <>{children ?? <button type="button">Sign up</button>}</>
  ),
  UserButton: () => <div data-testid="clerk-user-button" />,
}));

describe('WorkspaceShell', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      activeModel: 'gemini-2.5-pro',
      compareModels: ['gemini-2.5-pro', 'claude-sonnet-4'],
      mode: 'chat',
      isLeftRailCollapsed: false,
      isCanvasOpen: false,
      tavilyEnabled: false,
      activeWorkspaceId: 'ws-general',
      activeThreadId: null,
      drafts: {},
      sessionTokens: 0,
      sessionCostUsd: 0,
    });
  });

  it('renders LeftRail, TopBar, stage children, and toggles LivingCanvas', () => {
    render(
      <WorkspaceShell>
        <div data-testid="stage-content">Stage Ready</div>
      </WorkspaceShell>
    );

    expect(screen.getByText('Looma')).toBeInTheDocument();
    expect(screen.getByText('General')).toBeInTheDocument();
    expect(screen.getByTestId('stage-content')).toBeInTheDocument();
    expect(screen.getAllByText('Gemini 2.5 Pro').length).toBeGreaterThan(0);

    const canvasToggle = screen.getByRole('button', {
      name: /toggle living canvas/i,
    });
    fireEvent.click(canvasToggle);

    expect(useWorkspaceStore.getState().isCanvasOpen).toBe(true);
    expect(
      screen.getByRole('complementary', { name: /living canvas drawer/i })
    ).toBeInTheDocument();
  });

  it('switches workspace modes from TopBar', () => {
    render(
      <WorkspaceShell>
        <div>Stage</div>
      </WorkspaceShell>
    );

    const modeNav = screen.getByRole('navigation', { name: /workspace mode/i });
    const compareButton = within(modeNav).getByRole('button', {
      name: /^compare$/i,
    });
    fireEvent.click(compareButton);

    expect(useWorkspaceStore.getState().mode).toBe('compare');
  });
});
