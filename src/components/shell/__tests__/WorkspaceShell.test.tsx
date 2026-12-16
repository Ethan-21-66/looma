import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StudioRedirectPage from '@/app/(workspace)/studio/page';
import { DEFAULT_MODEL_ID } from '@/lib/ai/registry';
import {
  deduplicateWorkspaces,
  migrateWorkspaceStoreState,
  useWorkspaceStore,
} from '@/stores/useWorkspaceStore';
import type { ThreadMode } from '@/types/database';
import { WorkspaceShell } from '../WorkspaceShell';

const mockRedirect = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({
    push: vi.fn(),
  }),
  redirect: (...args: unknown[]) => mockRedirect(...args),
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
      streamingThreadId: null,
      ambientMotion: true,
      reducedMotionOverride: false,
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

  it('removes all Media Studio entry points, normalizes legacy studio mode/model, and redirects /studio to /workspace', () => {
    render(
      <WorkspaceShell>
        <div>Stage</div>
      </WorkspaceShell>
    );

    const modeNav = screen.getByRole('navigation', { name: /workspace mode/i });
    expect(within(modeNav).getByRole('button', { name: /^chat$/i })).toBeInTheDocument();
    expect(within(modeNav).getByRole('button', { name: /^compare$/i })).toBeInTheDocument();
    expect(within(modeNav).queryByRole('button', { name: /studio/i })).not.toBeInTheDocument();

    expect(screen.queryByRole('link', { name: /media studio/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('studio-engine-pill')).not.toBeInTheDocument();

    const mobileNav = screen.getByRole('navigation', { name: /mobile workspace bar/i });
    expect(within(mobileNav).queryByRole('button', { name: /studio/i })).not.toBeInTheDocument();

    // Runtime & persisted state guards normalize any incoming 'studio' mode to 'chat'
    useWorkspaceStore.getState().setMode('studio' as unknown as ThreadMode);
    expect(useWorkspaceStore.getState().mode).toBe('chat');

    const migrated = migrateWorkspaceStoreState({
      mode: 'studio',
      activeModel: 'kling-v1.6',
      studioItems: [{ taskId: 'legacy-1' }],
      threads: [{ id: 't-old', mode: 'studio', activeModel: 'kling-v1.6' }],
    });
    expect(migrated.mode).toBe('chat');
    expect(migrated.activeModel).toBe(DEFAULT_MODEL_ID);
    expect(migrated.studioItems).toBeUndefined();
    expect((migrated.threads as Array<{ mode: string; activeModel: string }>)[0]).toEqual({
      id: 't-old',
      mode: 'chat',
      activeModel: DEFAULT_MODEL_ID,
    });

    // Direct /studio route redirects to /workspace
    mockRedirect.mockClear();
    StudioRedirectPage();
    expect(mockRedirect).toHaveBeenCalledWith('/workspace');
  });

  it('keeps AmbientBackground calm (no cursor spotlight/scanner) while supporting data-streaming, visibility pause, and reducedMotionOverride', () => {
    try {
      render(
        <WorkspaceShell>
          <div>Stage</div>
        </WorkspaceShell>
      );

      const mesh = screen.getByTestId('ambient-mesh');
      expect(mesh).toHaveAttribute('data-streaming', 'false');
      expect(mesh).toHaveAttribute('data-paused', 'false');
      expect(mesh).toHaveAttribute('data-motion', 'active');
      expect(
        screen.queryByTestId('ambient-cursor-grid')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('ambient-scanner-sweep')
      ).not.toBeInTheDocument();
      expect(mesh.querySelectorAll('[class*="studio-sweep-"]').length).toBe(2);
      expect(mesh.querySelector('#studio-coord-grid')).toBeInTheDocument();

      // Streaming state toggles data-streaming="true"
      act(() => {
        useWorkspaceStore.setState({ streamingThreadId: 'thread-live-1' });
      });
      expect(mesh).toHaveAttribute('data-streaming', 'true');

      act(() => {
        useWorkspaceStore.setState({ streamingThreadId: null });
      });
      expect(mesh).toHaveAttribute('data-streaming', 'false');

      // Tab hidden toggles data-paused directly on the DOM node
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => true,
      });
      fireEvent(document, new Event('visibilitychange'));
      expect(mesh).toHaveAttribute('data-paused', 'true');

      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => false,
      });
      fireEvent(document, new Event('visibilitychange'));
      expect(mesh).toHaveAttribute('data-paused', 'false');

      // reducedMotionOverride stops orb animations while keeping calm static grid
      act(() => {
        useWorkspaceStore.setState({ reducedMotionOverride: true });
      });
      expect(mesh).toHaveAttribute('data-motion', 'reduced');
      expect(mesh.querySelectorAll('[class*="studio-sweep-"]').length).toBe(0);
      expect(mesh.querySelector('#studio-coord-grid')).toBeInTheDocument();
    } finally {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => false,
      });
    }
  });

  it('deduplicates General workspaces by id and case-insensitive name, hides Demo: On when live keys exist, and omits unread Canvas dot by default', () => {
    const { workspaces, idMap } = deduplicateWorkspaces([
      { id: 'ws-general', name: 'General', icon: 'layers', color: '#E04422', systemPrompt: null, sortOrder: 0 },
      { id: 'uuid-general-1', name: 'general', icon: 'layers', color: '#E04422', systemPrompt: null, sortOrder: 1 },
      { id: 'uuid-general-2', name: 'General', icon: 'layers', color: '#E04422', systemPrompt: null, sortOrder: 2 },
      { id: 'ws-coding', name: 'Coding', icon: 'code', color: '#FF5630', systemPrompt: null, sortOrder: 3 },
    ]);
    expect(workspaces.map((w) => w.name)).toEqual(['General', 'Coding']);
    expect(workspaces[0].id).toBe('uuid-general-1');
    expect(idMap.get('ws-general')).toBe('uuid-general-1');
    expect(idMap.get('uuid-general-2')).toBe('uuid-general-1');

    const migrated = migrateWorkspaceStoreState({
      workspaces: [
        { id: 'ws-general', name: 'General', icon: 'layers', color: '#E04422', sortOrder: 0 },
        { id: 'uuid-general-1', name: 'General', icon: 'layers', color: '#E04422', sortOrder: 1 },
      ],
      activeWorkspaceId: 'ws-general',
      threads: [{ id: 't-1', workspaceId: 'ws-general', title: 'Hi', activeModel: 'gemini-4-hydrogen', mode: 'chat' }],
    });
    expect((migrated.workspaces as Array<{ id: string }>).length).toBe(1);
    expect(migrated.activeWorkspaceId).toBe('uuid-general-1');
    expect((migrated.threads as Array<{ workspaceId: string }>)[0].workspaceId).toBe('uuid-general-1');

    useWorkspaceStore.setState({
      connectedProviders: ['gemini'],
      demoPreviewMode: true,
      hasUnreadArtifact: false,
      artifactsById: {
        'art-old': {
          id: 'art-old',
          threadId: 't-old',
          title: 'Old Artifact',
          artifactType: 'html',
          language: 'html',
          currentVersion: 1,
          selectedVersion: 1,
          content: '<div/>',
          mediaUrl: null,
          googleDocUrl: null,
          versions: [],
          files: [],
          updatedAt: new Date().toISOString(),
        },
      },
    });

    render(
      <WorkspaceShell>
        <div>Stage</div>
      </WorkspaceShell>
    );

    expect(screen.queryByText(/Demo: On/i)).not.toBeInTheDocument();
    const canvasToggle = screen.getByRole('button', {
      name: /toggle living canvas/i,
    });
    expect(canvasToggle.querySelector('.rounded-full')).toBeNull();
  });
});
