import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ShowcasePage from '@/app/page';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const mockSetTheme = vi.fn();
const mockSignOut = vi.fn();
const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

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

  it('renders B.2 micro-fixes and Stage C Live Console Preview cleanly', async () => {
    render(<ShowcasePage />);

    // Stage 6.5: static non-live eyebrow pill removed; Hero H1 & relatable chips rendered cleanly
    expect(
      screen.queryByText(/LOOMA · MULTI-MODEL AI WORKSPACE & CONSOLE/i)
    ).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Every model.One loom.'
    );
    expect(screen.getByText('3-day Kyoto architecture walk')).toBeInTheDocument();
    expect(screen.getByText('Explain recursion two ways')).toBeInTheDocument();
    expect(screen.getByText('Weekly HTML status card')).toBeInTheDocument();
    expect(screen.getByTestId('hero-models-value')).toHaveClass('whitespace-nowrap');
    expect(screen.getByTestId('hero-models-value')).toHaveAttribute('title');
    expect(screen.getByTestId('hero-models-value')).toHaveAttribute('aria-label');
    expect(screen.getByTestId('hero-fallback-value')).toHaveClass('whitespace-nowrap');
    expect(screen.getByTestId('hero-fallback-value')).toHaveAttribute('title');
    expect(screen.getByTestId('hero-fallback-value')).toHaveAttribute('aria-label');
    expect(screen.getByTestId('compare-section-prompt')).toHaveTextContent(
      /Compare two ways to explain recursion/i
    );

    // Header Open Console -> /workspace; third Hero link ("Preview Console") removed in Stage 3
    expect(screen.queryByTestId('hero-jump-to-console')).not.toBeInTheDocument();

    const headerConsoleLink = screen.getByTestId('header-open-console');
    expect(headerConsoleLink).toHaveAttribute('href', '/workspace');
    expect(headerConsoleLink).toHaveTextContent(/Open Console/i);

    // Header navigation includes Preview anchor targeting Section 07 & only ONE theme toggle exists
    expect(
      screen.getByRole('link', { name: 'Preview' })
    ).toHaveAttribute('href', '#live-console-preview');
    expect(screen.getAllByTestId('showcase-theme-toggle')).toHaveLength(1);

    // VerifiedProviderStrip, 17 live models copy, WeaveTelemetryRail, 3-box step notes, and Canvas thumbnail removed
    expect(screen.queryByTestId('verified-provider-strip')).not.toBeInTheDocument();
    expect(screen.queryByText(/17 live models/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('real-workspace-proof-band')).not.toBeInTheDocument();
    expect(screen.queryByTestId('route-step-notes')).not.toBeInTheDocument();

    // Live 1-line status captions inside Canvas & Control footers + Inspect 429 folded inside Spend Caps card
    expect(screen.getByTestId('canvas-status-caption')).toBeInTheDocument();
    expect(screen.getByTestId('control-status-caption')).toBeInTheDocument();
    const spendCapsCard = screen.getByTestId('control-spend-caps-card');
    expect(spendCapsCard).toContainElement(
      screen.getByTestId('control-inspect-429')
    );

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

    // Control card uses "Server-side encrypted" and CTA band uses concrete copy (no "frontier model" or "three-zone console")
    expect(screen.getByText(/Server-side encrypted/i)).toBeInTheDocument();
    expect(screen.getByTestId('final-cta-band')).toHaveTextContent(
      /Route, compare, and build across every model/i
    );
    expect(screen.queryByText(/frontier model/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/three-zone console/i)).not.toBeInTheDocument();

    // Peripheral clutter removed: no top provider datum bar, no fixed right 01-07 rail; 1px header scroll-progress hairline present
    expect(screen.queryByTestId('hero-loom-head')).not.toBeInTheDocument();
    expect(screen.queryByTestId('weave-telemetry-rail')).not.toBeInTheDocument();
    expect(screen.getByTestId('header-scroll-progress')).toBeInTheDocument();
    expect(screen.getByTestId('footer-release-toggle')).toHaveTextContent(
      'Release [G]'
    );

    // Stage B/4 5 sections + Stage C 07 Live Console Preview section + guided step captions
    expect(screen.getByText('02 · ROUTE')).toBeInTheDocument();
    expect(screen.getByTestId('route-step-caption')).toBeInTheDocument();
    expect(screen.getByText('03 · COMPARE')).toBeInTheDocument();
    expect(screen.getByTestId('compare-caption')).toBeInTheDocument();
    expect(screen.getByText('04 · CANVAS')).toBeInTheDocument();
    expect(screen.getByText('05 · STUDIO')).toBeInTheDocument();
    expect(screen.getByTestId('studio-caption')).toBeInTheDocument();
    expect(screen.getByText('06 · CONTROL')).toBeInTheDocument();
    expect(
      screen.getByText('07 · LIVE CONSOLE PREVIEW / QUICK LAUNCH')
    ).toBeInTheDocument();

    // Stage 4 interactive controls work via click/keyboard
    fireEvent.click(screen.getByTestId('route-policy-fastest'));
    expect(screen.getByTestId('route-primary-node')).toHaveTextContent(
      'gemini-3.5-flash'
    );

    fireEvent.click(screen.getByTestId('section-compare-vote-a'));
    expect(screen.getByTestId('compare-vote-confirmation')).toHaveTextContent(
      /Vote recorded for Lane A/i
    );
    fireEvent.click(screen.getByTestId('section-compare-reveal'));
    expect(screen.getByTestId('compare-section-header')).toHaveTextContent(
      /gemini-4-hydrogen/i
    );

    fireEvent.click(screen.getByTestId('canvas-copy-btn'));
    expect(screen.getByTestId('canvas-copy-btn')).toHaveTextContent(/Copied/i);

    fireEvent.click(screen.getByTestId('studio-send-to-chat'));
    expect(screen.getByTestId('studio-chat-badge')).toHaveTextContent(
      /Attached to Thread/i
    );

    fireEvent.click(screen.getByTestId('control-privacy-toggle'));
    expect(
      screen.getByTestId('control-privacy-confirmation')
    ).toHaveTextContent(/Zero-history active/i);

    // Stage 5/7 Live Console Preview: relatable Kyoto prompt + launch intent contract across all 4 scenes
    // Canonical ARIA tab strip + compact mobile thread switcher (<1024px) + zero empty standby void
    const launchLink = await screen.findByTestId('open-in-live-console-link');
    expect(screen.getByTestId('mobile-thread-switcher')).toBeInTheDocument();
    expect(screen.queryByTestId('stage-c-standby')).not.toBeInTheDocument();
    expect(screen.getByTestId('stage-c-user-bubble')).toHaveTextContent(
      /Plan a 3-day Kyoto architectural walking itinerary/i
    );
    expect(screen.getByTestId('demo-tablist-edge-fade')).toBeInTheDocument();
    expect(launchLink).toHaveAttribute('data-variant', 'secondary');
    expect(launchLink.getAttribute('href')).toContain('mode=chat');
    expect(launchLink.getAttribute('href')).toContain('Kyoto');
    expect(launchLink.getAttribute('href')).toContain('from=showcase');

    // Keyboard arrow navigation switches tablist scenes cleanly
    const routeTab = screen.getByTestId('demo-scene-tab-route');
    fireEvent.keyDown(routeTab, { key: 'ArrowRight' });
    expect(screen.getByTestId('demo-scene-tab-compare')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(launchLink.getAttribute('href')).toContain('mode=compare');
    expect(launchLink.getAttribute('href')).toContain('recursion');

    fireEvent.click(screen.getByTestId('demo-scene-tab-canvas'));
    expect(launchLink.getAttribute('href')).toContain('mode=canvas');
    expect(launchLink.getAttribute('href')).toContain('weekly');

    fireEvent.click(screen.getByTestId('demo-scene-tab-studio'));
    expect(launchLink.getAttribute('href')).toContain('mode=studio');
    expect(launchLink.getAttribute('href')).toContain('pavilion');

    // Takeover upgrades Open in Live Console to primary filled vermilion and reveals Resume Auto-Tour
    fireEvent.focus(screen.getByTestId('stage-c-composer-input'));
    expect(launchLink).toHaveAttribute('data-variant', 'primary');
    expect(screen.getByTestId('resume-auto-tour')).toBeInTheDocument();

    // Local Sandbox badge exposes tooltip text on hover/focus
    fireEvent.focus(screen.getByTestId('local-sandbox-badge'));
    expect(screen.getByTestId('local-sandbox-tooltip')).toHaveTextContent(
      'Zero network · No keys · Launch prefills only'
    );

    // Stage 6 Optional Zero-Gravity: G inside input does NOT trigger; G outside input engages and Esc restores
    const composerInput = screen.getByTestId('stage-c-composer-input');
    fireEvent.keyDown(composerInput, { key: 'g' });
    expect(screen.queryByTestId('zero-gravity-banner')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'g' });
    expect(screen.getByTestId('zero-gravity-banner')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('zero-gravity-banner')).not.toBeInTheDocument();
  });
});
