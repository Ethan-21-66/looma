import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ShowcasePage from '@/app/page';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const mockSetTheme = vi.fn();
const mockSignOut = vi.fn();

vi.mock('next-themes', () => ({
  useTheme: () => ({
    theme: 'dark',
    resolvedTheme: 'dark',
    setTheme: mockSetTheme,
  }),
}));

vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({
    isLoaded: true,
    isSignedIn: true,
    user: {
      firstName: 'Ada',
      username: 'ada',
      primaryEmailAddress: { emailAddress: 'ada@looma.dev' },
    },
  }),
  useClerk: () => ({
    signOut: mockSignOut,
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
}));

describe('Stage B.2 + Stage C Showcase (/)', () => {
  beforeEach(() => {
    mockSetTheme.mockReset();
    mockSignOut.mockReset();
    useWorkspaceStore.setState({
      activeThreadId: 'thread-showcase-1',
      threads: [
        {
          id: 'thread-showcase-1',
          workspaceId: 'ws-general',
          title: 'Hi',
          mode: 'chat',
          activeModel: 'gemini-4-hydrogen',
          isPinned: false,
          updatedAt: new Date(Date.now() - 120_000).toISOString(),
        },
      ],
    });
  });

  it('renders B.2 micro-fixes and Stage C Live Console Preview cleanly', () => {
    render(<ShowcasePage />);

    expect(
      screen.getByText(/LOOMA · MULTI-MODEL AI WORKSPACE & CONSOLE/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Every model.One loom.'
    );

    // Differentiated CTAs: Hero "Preview Console" -> #live-console-preview; Header "Open Console" -> /workspace
    const heroPreviewLink = screen.getByTestId('hero-jump-to-console');
    expect(heroPreviewLink).toHaveAttribute('href', '#live-console-preview');
    expect(heroPreviewLink).toHaveTextContent(/Preview Console/i);

    const headerConsoleLink = screen.getByTestId('header-open-console');
    expect(headerConsoleLink).toHaveAttribute('href', '/workspace');
    expect(headerConsoleLink).toHaveTextContent(/Open Console/i);

    // Header navigation includes Preview anchor targeting Section 07 & only ONE theme toggle exists
    expect(
      screen.getByRole('link', { name: 'Preview' })
    ).toHaveAttribute('href', '#live-console-preview');
    expect(screen.getAllByTestId('showcase-theme-toggle')).toHaveLength(1);

    // Short/default thread title ("Hi") falls back to "Continue: your last thread"
    const continueLink = screen.getByTestId('continue-where-left-off');
    expect(continueLink).toHaveTextContent(/Continue:your last thread/i);
    expect(continueLink).toHaveAttribute('href', '/c/thread-showcase-1');

    // Reserved auth slot + circular tokenized avatar menu with dynamic name & email
    expect(screen.getByTestId('header-auth-slot')).toBeInTheDocument();
    const avatarTrigger = screen.getAllByTestId('showcase-avatar-trigger')[0];
    expect(avatarTrigger).toHaveClass('rounded-full');
    fireEvent.click(avatarTrigger);
    const avatarMenu = screen.getByTestId('showcase-avatar-menu');
    expect(avatarMenu).toHaveTextContent('Ada');
    expect(avatarMenu).toHaveTextContent('ada@looma.dev');

    // Control card uses "Server-side encrypted" and CTA band uses "Open the full three-zone console."
    expect(screen.getByText(/Server-side encrypted/i)).toBeInTheDocument();
    expect(
      screen.getByText('Open the full three-zone console.')
    ).toBeInTheDocument();

    // Stage B 5 sections + Stage C 07 Live Console Preview section
    expect(screen.getByText('02 · ROUTE')).toBeInTheDocument();
    expect(screen.getByText('03 · COMPARE')).toBeInTheDocument();
    expect(screen.getByText('04 · CANVAS')).toBeInTheDocument();
    expect(screen.getByText('05 · STUDIO')).toBeInTheDocument();
    expect(screen.getByText('06 · CONTROL')).toBeInTheDocument();
    expect(
      screen.getByText('07 · LIVE CONSOLE PREVIEW / QUICK LAUNCH')
    ).toBeInTheDocument();
  });
});
