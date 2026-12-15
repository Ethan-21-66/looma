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

describe('WorkspaceShell', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      activeModel: 'gemini-4-hydrogen',
      compareModels: ['gemini-4-hydrogen', 'claude-sonnet-5-5'],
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

  it('renders LeftRail, TopBar, stage children, and toggles LivingCanvas', async () => {
    render(
      <WorkspaceShell>
        <div data-testid="stage-content">Stage Ready</div>
      </WorkspaceShell>
    );

    expect(screen.getByText('Looma')).toBeInTheDocument();
    expect(screen.getByText('General')).toBeInTheDocument();
    expect(screen.getByTestId('stage-content')).toBeInTheDocument();
    expect(screen.getAllByText('Gemini 4 Hydrogen').length).toBeGreaterThan(0);
    expect(screen.getByTestId('ambient-mesh')).toHaveAttribute(
      'data-theme-mesh',
      'dark'
    );
    expect(
      screen.getByTestId('ambient-mesh').querySelectorAll('[class*="studio-sweep-"]')
        .length
    ).toBeGreaterThan(0);
    expect(
      screen.getByTestId('ambient-mesh').querySelector('#studio-coord-grid')
    ).toBeInTheDocument();

    const canvasToggle = screen.getByRole('button', {
      name: /toggle living canvas/i,
    });
    fireEvent.click(canvasToggle);

    expect(useWorkspaceStore.getState().isCanvasOpen).toBe(true);
    expect(
      await screen.findByRole('complementary', { name: /living canvas drawer/i })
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

  it('hides usage meter at zero usage and opens popover safely on click when usage > 0 with unknown model or missing stats', () => {
    const { rerender } = render(
      <WorkspaceShell>
        <div>Stage</div>
      </WorkspaceShell>
    );

    expect(
      screen.queryByTitle(/inspect session tokens, cost & context window/i)
    ).not.toBeInTheDocument();

    useWorkspaceStore.setState({
      activeModel: 'unknown-custom-slug',
      sessionTokens: 120,
      sessionInputTokens: undefined as unknown as number,
      sessionOutputTokens: undefined as unknown as number,
      sessionCostUsd: undefined as unknown as number,
      sessionUsageByModel: undefined as unknown as Record<
        string,
        {
          modelId: string;
          inputTokens: number;
          outputTokens: number;
          costUsd: number;
        }
      >,
    });

    rerender(
      <WorkspaceShell>
        <div>Stage</div>
      </WorkspaceShell>
    );

    const hudTrigger = screen.getByTitle(
      /inspect session tokens, cost & context window/i
    );
    fireEvent.click(hudTrigger);

    expect(screen.getByText('Session Usage & Context')).toBeInTheDocument();
    expect(screen.getByText(/Thread Context/i)).toBeInTheDocument();
  });

  it('opens TopBar Model Picker and updates activeModel cleanly', () => {
    useWorkspaceStore.setState({ connectedProviders: ['gemini'] });
    render(
      <WorkspaceShell>
        <div>Stage</div>
      </WorkspaceShell>
    );

    const pickerTrigger = screen
      .getAllByRole('button')
      .find((b) => b.getAttribute('data-tour') === 'model-picker');
    expect(pickerTrigger).toBeDefined();
    fireEvent.click(pickerTrigger!);

    expect(screen.getByText('Google Gemini 4 & 3.5')).toBeInTheDocument();
    fireEvent.click(screen.getAllByText(/^Gemini 3\.5 Flash$/i)[0]);
    expect(useWorkspaceStore.getState().activeModel).toBe('gemini-3.5-flash');
  });

  it('renders LeftRail sections, empty state, and toggles collapsed 60px icon rail', () => {
    render(
      <WorkspaceShell>
        <div>Stage</div>
      </WorkspaceShell>
    );

    expect(screen.getByText('Workspaces')).toBeInTheDocument();
    expect(screen.getByText('Threads')).toBeInTheDocument();
    expect(screen.getByText('No sessions in General')).toBeInTheDocument();
    expect(screen.getByText('Start a thread')).toBeInTheDocument();

    const presetsToggle = screen.getByRole('button', {
      name: /prompt presets/i,
    });
    expect(presetsToggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(presetsToggle);
    expect(presetsToggle).toHaveAttribute('aria-expanded', 'false');

    const collapseBtn = screen.getByRole('button', {
      name: /toggle sidebar/i,
    });
    fireEvent.click(collapseBtn);

    expect(useWorkspaceStore.getState().isLeftRailCollapsed).toBe(true);
    const aside = screen.getByRole('complementary', {
      name: /workspace navigation/i,
    });
    expect(aside.className).toContain('w-[60px]');
    expect(
      screen.getByRole('button', { name: /expand sidebar/i })
    ).toBeInTheDocument();
  });

  it('displays real Clerk user account identity and hides redundant header counts', () => {
    render(
      <WorkspaceShell>
        <div>Stage</div>
      </WorkspaceShell>
    );

    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('ada@looma.dev')).toBeInTheDocument();
    expect(screen.queryByText('Synced account')).not.toBeInTheDocument();
  });

  it('filters Model Picker by provider chip cleanly', () => {
    useWorkspaceStore.setState({
      liveFetchedModels: [
        {
          id: 'mistralai/mistral-large',
          name: 'Mistral Large',
          provider: 'openrouter',
          contextWindow: 128_000,
        },
        {
          id: 'gpt-6.2-sol',
          name: 'GPT-6.2 Sol',
          provider: 'openai',
          contextWindow: 400_000,
        },
      ],
    });
    render(
      <WorkspaceShell>
        <div>Stage</div>
      </WorkspaceShell>
    );

    const pickerTrigger = screen
      .getAllByRole('button')
      .find((b) => b.getAttribute('data-tour') === 'model-picker');
    fireEvent.click(pickerTrigger!);

    const mistralTab = screen.getByRole('tab', { name: 'Mistral' });
    fireEvent.click(mistralTab);
    expect(screen.getByText('Mistral Large')).toBeInTheDocument();
    expect(screen.queryByText('GPT-6.2 Sol')).not.toBeInTheDocument();
  });

  it('compacts Model Picker when LivingCanvas opens, removes workspace count badge, and pins TopBar at z-20', async () => {
    useWorkspaceStore.setState({ isCanvasOpen: true });

    render(
      <WorkspaceShell>
        <div>Stage</div>
      </WorkspaceShell>
    );

    const header = document.querySelector('header');
    expect(header?.className).toContain('sticky');
    expect(header?.className).toContain('z-20');

    const pickerTrigger = screen
      .getAllByRole('button')
      .find((b) => b.getAttribute('data-tour') === 'model-picker');
    expect(pickerTrigger).toBeDefined();
    expect(pickerTrigger).toHaveAttribute('data-compact', 'true');

    const wsSwitcher = screen.getByRole('button', {
      name: /workspace switcher/i,
    });
    expect(wsSwitcher).toHaveTextContent('General');
    expect(wsSwitcher.textContent?.trim()).toBe('General');
  });
});
