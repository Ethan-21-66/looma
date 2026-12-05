import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { CanvasEditor } from '@/components/canvas/CanvasEditor';
import { VersionSlider } from '@/components/canvas/VersionSlider';
import { MessageCard } from '@/components/chat/MessageCard';
import { SplitArenaView } from '@/components/compare/SplitArenaView';
import { TopBar } from '@/components/shell/TopBar';
import { MediaGallery } from '@/components/studio/MediaGallery';
import { MediaGeneratorForm } from '@/components/studio/MediaGeneratorForm';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedArtifact, UnifiedMessage } from '@/types/ai';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({
    theme: 'light',
    resolvedTheme: 'light',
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
  }) => (when === 'signed-in' ? <>{children}</> : null),
  SignInButton: () => <button type="button">Sign in</button>,
  SignUpButton: () => <button type="button">Get started</button>,
  UserButton: () => <div data-testid="clerk-user-button" />,
}));

describe('Sprint 2 Workspace UI Integrations', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      mode: 'chat',
      activeModel: 'gemini-4-hydrogen',
      compareModels: [
        'gemini-4-hydrogen',
        'gemini-4-neon',
        'claude-sonnet-5-5',
        'gpt-6.2-sol',
      ],
      compareVotes: {},
      compareBlindByGroup: {},
      compareJudgeByGroup: {},
      routingPolicy: 'best_quality',
      routingLogs: [],
      canvasSelectedSnippet: null,
      studioItems: [],
      studioReuseDraft: null,
    });
  });

  it('shows Auto-Route transparency reason and 1-click override on MessageCard', () => {
    const onRegenerateById = vi.fn();
    const msg: UnifiedMessage = {
      id: 'msg-auto-1',
      threadId: 'thread-1',
      role: 'assistant',
      content: 'Debug trace resolved cleanly.',
      modelId: 'gemini-4-hydrogen',
      autoRouted: true,
      routingReason: 'Complex debugging',
      attachments: [],
      citations: [],
      createdAt: '2026-12-04T12:00:00.000Z',
    };

    render(
      <TooltipProvider>
        <MessageCard message={msg} onRegenerateById={onRegenerateById} />
      </TooltipProvider>
    );

    expect(screen.getByText(/Routed to Gemini 4 Hydrogen/i)).toBeInTheDocument();
    expect(screen.getByText(/Complex debugging/i)).toBeInTheDocument();

    const overrideBtn = screen.getByRole('button', {
      name: /try with gemini 3\.5 flash/i,
    });
    fireEvent.click(overrideBtn);
    expect(onRegenerateById).toHaveBeenCalledWith(
      'msg-auto-1',
      'gemini-3.5-flash'
    );
  });

  it('replaces chat model selector with Studio Kling pill when mode is studio', () => {
    useWorkspaceStore.setState({ mode: 'studio' });
    render(
      <TooltipProvider>
        <TopBar />
      </TooltipProvider>
    );

    expect(screen.getByTestId('studio-engine-pill')).toHaveTextContent(
      'Studio · Kling Engine'
    );
    expect(
      screen.queryByRole('button', { name: /select ai model/i })
    ).not.toBeInTheDocument();
  });

  it('renders up to 4 Arena columns, Blind Mode toggle, Voting Leaderboard, and Diff View', () => {
    const cols: UnifiedMessage[] = [
      {
        id: 'c1',
        threadId: 't-arena',
        role: 'assistant',
        content: 'Option 1 line\nCommon line',
        modelId: 'gemini-4-hydrogen',
        compareGroupId: 'grp-s2',
        compareLatencyMs: 420,
        attachments: [],
        citations: [],
        tokenUsage: { promptTokens: 10, completionTokens: 20, estimatedCostUsd: 0.0001 },
        createdAt: '2026-12-04T12:00:00.000Z',
      },
      {
        id: 'c2',
        threadId: 't-arena',
        role: 'assistant',
        content: 'Option 2 line\nCommon line',
        modelId: 'gemini-4-neon',
        compareGroupId: 'grp-s2',
        compareLatencyMs: 900,
        attachments: [],
        citations: [],
        tokenUsage: { promptTokens: 10, completionTokens: 25, estimatedCostUsd: 0.0004 },
        createdAt: '2026-12-04T12:00:00.000Z',
      },
      {
        id: 'c3',
        threadId: 't-arena',
        role: 'assistant',
        content: 'Option 3 response',
        modelId: 'claude-sonnet-5-5',
        compareGroupId: 'grp-s2',
        attachments: [],
        citations: [],
        createdAt: '2026-12-04T12:00:00.000Z',
      },
      {
        id: 'c4',
        threadId: 't-arena',
        role: 'assistant',
        content: 'Error: Rate limit exceeded',
        modelId: 'gpt-6.2-sol',
        compareGroupId: 'grp-s2',
        isError: true,
        attachments: [],
        citations: [],
        createdAt: '2026-12-04T12:00:00.000Z',
      },
    ];

    render(<SplitArenaView columns={cols} />);
    expect(screen.getByText('Arena · 4 Models')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();

    // Turn on Blind Mode -> hides model names until voted
    fireEvent.click(screen.getByRole('button', { name: /blind mode/i }));
    expect(screen.getByText('Model A')).toBeInTheDocument();

    // Vote Winner on first column -> unlocks real names & logs leaderboard vote
    const voteButtons = screen.getAllByRole('button', { name: /vote winner/i });
    fireEvent.click(voteButtons[0]);
    expect(
      useWorkspaceStore.getState().compareVotes['grp-s2']?.winnerModelId
    ).toBe('gemini-4-hydrogen');
    expect(screen.getByText('Leaderboard (1)')).toBeInTheDocument();

    // Toggle Diff View
    fireEvent.click(screen.getByRole('button', { name: /diff view/i }));
    expect(screen.getByText('Response Diff')).toBeInTheDocument();
  });

  it('uses "Ask AI to edit selection" and inline visual diff in Canvas components', () => {
    const artifact: UnifiedArtifact = {
      id: 'art-s2',
      threadId: 't-1',
      title: 'Dashboard',
      artifactType: 'html',
      language: 'html',
      currentVersion: 2,
      selectedVersion: 2,
      content: '<div>v2 content</div>',
      mediaUrl: null,
      googleDocUrl: null,
      versions: [
        {
          versionNumber: 1,
          content: '<div>v1 content</div>',
          mediaUrl: null,
          promptNote: 'Init',
          createdAt: '2026-12-04T10:00:00.000Z',
        },
        {
          versionNumber: 2,
          content: '<div>v2 content</div>',
          mediaUrl: null,
          promptNote: 'Refined',
          createdAt: '2026-12-04T10:05:00.000Z',
        },
      ],
      updatedAt: '2026-12-04T10:05:00.000Z',
    };

    useWorkspaceStore.setState({ canvasSelectedSnippet: '<button>Save</button>' });
    render(
      <>
        <VersionSlider artifact={artifact} />
        <CanvasEditor artifact={artifact} />
      </>
    );

    expect(screen.getByText('Ask AI to edit selection')).toBeInTheDocument();
    expect(screen.getByText(/<button>Save<\/button>/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /diff/i }));
    expect(screen.getByText(/v1 → v2/)).toBeInTheDocument();
    expect(screen.getByText(/v1 content/)).toBeInTheDocument();
    expect(screen.getAllByText(/v2 content/).length).toBeGreaterThanOrEqual(2);
  });

  it('disables Studio Generate when prompt empty, marks active aspect ratio, filters gallery & reuses settings', () => {
    useWorkspaceStore.setState({
      studioItems: [
        {
          taskId: 'job-done-1',
          mediaType: 'image',
          prompt: 'Cyberpunk greenhouse rain',
          aspectRatio: '21:9',
          status: 'succeed',
          mediaUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
          source: 'mock',
          isFavorite: true,
          createdAt: '2026-12-04T11:00:00.000Z',
        },
        {
          taskId: 'job-active-2',
          mediaType: 'video',
          prompt: 'Aerial drone coastline',
          aspectRatio: '16:9',
          status: 'processing',
          progress: 65,
          etaSeconds: 4,
          source: 'mock',
          createdAt: '2026-12-04T11:05:00.000Z',
        },
      ],
    });

    render(
      <>
        <MediaGeneratorForm />
        <MediaGallery />
      </>
    );

    const genBtn = screen.getByRole('button', { name: /generate image/i });
    expect(genBtn).toBeDisabled();

    const ratio219 = screen.getByRole('button', { name: '21:9' });
    fireEvent.click(ratio219);
    expect(ratio219).toHaveAttribute('aria-pressed', 'true');

    // Queue renders active job progress & Cancel
    expect(screen.getByLabelText('Generation job queue')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    // Filter gallery to Favorites -> shows Cybersecurity greenhouse rain
    fireEvent.click(screen.getByRole('button', { name: 'Favorites' }));
    expect(screen.getAllByText('Cyberpunk greenhouse rain').length).toBeGreaterThan(0);

    // Reuse settings -> loads prompt into form
    fireEvent.click(screen.getByRole('button', { name: 'Reuse' }));
    expect(screen.getByLabelText('Media generation prompt')).toHaveValue(
      'Cyberpunk greenhouse rain'
    );
  });
});
