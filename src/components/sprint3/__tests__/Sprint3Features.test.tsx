import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyStreamError } from '@/lib/ai/error-classify';
import {
  decodeThreadSharePayload,
  encodeThreadSharePayload,
} from '@/lib/ai/share';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ErrorFallbackBanner } from '@/components/chat/ErrorFallbackBanner';
import { MessageCard } from '@/components/chat/MessageCard';
import { CommandPalette } from '@/components/shell/CommandPalette';
import { KeyboardShortcutsModal } from '@/components/shell/KeyboardShortcutsModal';
import { LeftRail } from '@/components/shell/LeftRail';
import { extractTemplateVariables, PresetVariablesModal } from '@/components/shell/PresetVariablesModal';
import { TopBar } from '@/components/shell/TopBar';
import { PromptPresetsManager } from '@/components/settings/PromptPresetsManager';
import { UsageDashboardTab } from '@/components/settings/UsageDashboardTab';
import SettingsPage from '@/app/(workspace)/settings/page';
import NewThreadPage from '@/app/(workspace)/workspace/page';
import { DEFAULT_PROMPT_PRESETS, useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedMessage } from '@/types/ai';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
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
      fullName: 'Grace Hopper',
      primaryEmailAddress: { emailAddress: 'grace@looma.dev' },
    },
  }),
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

describe('Sprint 3 Looma 10/10 Features', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useWorkspaceStore.setState({
      mode: 'chat',
      activeModel: 'gemini-4-hydrogen',
      activeWorkspaceId: 'ws-general',
      activeThreadId: null,
      threads: [],
      trashedThreads: [],
      messagesByThread: {},
      artifactsById: {},
      studioItems: [],
      promptPresets: DEFAULT_PROMPT_PRESETS,
      privacyMode: false,
      setupChecklistDismissed: false,
      hasCompletedOnboarding: true,
      sessionTokens: 0,
      sessionInputTokens: 0,
      sessionOutputTokens: 0,
      sessionCachedTokens: 0,
      sessionCostUsd: 0,
      sessionUsageByModel: {},
      usageEvents: [],
      budgetCapUsd: null,
      isCommandPaletteOpen: false,
      isShortcutsModalOpen: false,
    });
  });

  it('encodes & decodes UTF-8 read-only share payloads and classifies provider errors accurately', () => {
    const msgs: UnifiedMessage[] = [
      {
        id: 'm1',
        threadId: 't1',
        role: 'user',
        content: 'Explain μ-services & latency in Go 🚀',
        modelId: null,
        attachments: [],
        citations: [],
        createdAt: '2026-12-04T10:00:00.000Z',
      },
    ];
    const encoded = encodeThreadSharePayload({
      title: 'Latency Deep Dive',
      messages: msgs,
    });
    const decoded = decodeThreadSharePayload(encoded);
    expect(decoded?.title).toBe('Latency Deep Dive');
    expect(decoded?.messages[0]?.content).toContain('🚀');

    expect(classifyStreamError('429 Too Many Requests retry after 45s').kind).toBe(
      'rate_limit'
    );
    expect(
      classifyStreamError('429 Too Many Requests retry after 45s').retryAfterSeconds
    ).toBe(45);
    expect(classifyStreamError('401 Invalid API key').kind).toBe('auth_invalid');
    expect(classifyStreamError('402 insufficient_quota exceeded').kind).toBe(
      'quota_exceeded'
    );
    expect(classifyStreamError('Blocked by safety content filter').kind).toBe(
      'content_filter'
    );
    expect(classifyStreamError('Failed to fetch endpoint').kind).toBe('network');
  });

  it('supports Duplicate thread, Soft-Delete to Trash + Undo Restore, and full-content sidebar search', () => {
    const tToday = {
      id: 't-today',
      workspaceId: 'ws-general',
      title: 'API Gateway Spec',
      activeModel: 'gemini-4-hydrogen',
      mode: 'chat' as const,
      updatedAt: new Date().toISOString(),
    };
    useWorkspaceStore.setState({
      threads: [tToday],
      messagesByThread: {
        't-today': [
          {
            id: 'msg-body-1',
            threadId: 't-today',
            role: 'user',
            content: 'How should we configure envoy rate-limit descriptors?',
            modelId: null,
            attachments: [],
            citations: [],
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });

    const store = useWorkspaceStore.getState();
    const copyId = store.duplicateThread('t-today');
    expect(copyId).toBeTruthy();
    expect(useWorkspaceStore.getState().threads).toHaveLength(2);

    void store.deleteThread('t-today');
    expect(useWorkspaceStore.getState().threads).toHaveLength(1);
    expect(useWorkspaceStore.getState().trashedThreads).toHaveLength(1);

    useWorkspaceStore.getState().restoreTrashedThread('t-today');
    expect(useWorkspaceStore.getState().threads).toHaveLength(2);
    expect(useWorkspaceStore.getState().trashedThreads).toHaveLength(0);

    render(
      <TooltipProvider>
        <LeftRail />
      </TooltipProvider>
    );

    expect(screen.getByLabelText(/Workspace switcher/i)).toBeInTheDocument();
    expect(screen.getByText('Today')).toBeInTheDocument();

    // Search matches body content ("envoy") inside thread messages
    const searchInput = screen.getByLabelText('Search threads');
    fireEvent.change(searchInput, { target: { value: 'envoy' } });
    expect(screen.getByText('API Gateway Spec')).toBeInTheDocument();
  });

  it('filters global CommandPalette across artifacts/messages with keyboard nav and opens Shortcuts Modal', () => {
    useWorkspaceStore.setState({
      isCommandPaletteOpen: true,
      isShortcutsModalOpen: true,
      threads: [
        {
          id: 't-search',
          workspaceId: 'ws-general',
          title: 'Rust Async Runtime',
          activeModel: 'gemini-4-neon',
          mode: 'chat',
          updatedAt: '2026-12-04T10:00:00.000Z',
        },
      ],
      messagesByThread: {
        't-search': [
          {
            id: 'm-tokio',
            threadId: 't-search',
            role: 'user',
            content: 'Compare tokio work-stealing queues vs glommio',
            modelId: null,
            attachments: [],
            citations: [],
            createdAt: '2026-12-04T10:00:00.000Z',
          },
        ],
      },
      artifactsById: {
        'art-tokio': {
          id: 'art-tokio',
          threadId: 't-search',
          title: 'Tokio Scheduler Widget',
          artifactType: 'html',
          language: 'html',
          currentVersion: 1,
          selectedVersion: 1,
          content: '<div>Widget</div>',
          mediaUrl: null,
          googleDocUrl: null,
          versions: [],
          updatedAt: '2026-12-04T10:00:00.000Z',
        },
      },
    });

    render(
      <>
        <CommandPalette />
        <KeyboardShortcutsModal />
      </>
    );

    const input = screen.getByPlaceholderText(/search threads, messages, artifacts/i);
    fireEvent.change(input, { target: { value: 'tokio' } });
    expect(screen.getByText('Tokio Scheduler Widget')).toBeInTheDocument();
    expect(
      screen.getByText(/Compare tokio work-stealing queues/i)
    ).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    // Shortcuts modal rendered cleanly
    expect(screen.getByText('Keyboard Shortcuts')).toBeInTheDocument();
    expect(
      screen.getByText('Open Global Search & Command Palette')
    ).toBeInTheDocument();
  });

  it('displays Summarize earlier messages with freed token estimate, Privacy badge, and Save as Preset on MessageCard', () => {
    useWorkspaceStore.setState({
      activeThreadId: 't-tok',
      privacyMode: true,
      sessionTokens: 800,
      sessionInputTokens: 300,
      sessionOutputTokens: 500,
      sessionCachedTokens: 120,
      sessionCostUsd: 0.0012,
      messagesByThread: {
        't-tok': [
          {
            id: 'm1',
            threadId: 't-tok',
            role: 'user',
            content: 'A'.repeat(400),
            modelId: null,
            attachments: [],
            citations: [],
            createdAt: '2026-12-04T10:00:00.000Z',
          },
          {
            id: 'm2',
            threadId: 't-tok',
            role: 'assistant',
            content: 'B'.repeat(400),
            modelId: 'gemini-4-hydrogen',
            attachments: [],
            citations: [],
            createdAt: '2026-12-04T10:01:00.000Z',
          },
          {
            id: 'm3',
            threadId: 't-tok',
            role: 'user',
            content: 'Follow up question',
            modelId: null,
            attachments: [],
            citations: [],
            createdAt: '2026-12-04T10:02:00.000Z',
          },
        ],
      },
    });

    const msgCardItem: UnifiedMessage = {
      id: 'm-preset',
      threadId: 't-tok',
      role: 'assistant',
      content: 'Audit every API boundary with Zod schemas.',
      modelId: 'gemini-4-hydrogen',
      attachments: [],
      citations: [],
      tokenUsage: {
        promptTokens: 50,
        completionTokens: 40,
        cachedTokens: 10,
        estimatedCostUsd: 0.0005,
      },
      createdAt: '2026-12-04T10:03:00.000Z',
    };

    render(
      <TooltipProvider>
        <TopBar />
        <MessageCard message={msgCardItem} />
      </TooltipProvider>
    );

    expect(screen.getByText('Privacy Mode')).toBeInTheDocument();
    const hudBtn = screen.getByTitle(
      /inspect session tokens, cost & context window/i
    );
    fireEvent.click(hudBtn);
    expect(screen.getByText('Summarize earlier messages')).toBeInTheDocument();
    expect(screen.getByText(/frees ~\d+ tok/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /save message as preset/i }));
    expect(
      useWorkspaceStore
        .getState()
        .promptPresets.some((p) =>
          p.prompt.includes('Audit every API boundary')
        )
    ).toBe(true);
  });

  it('supports UsageDashboard budget alerts, Settings tabs/encryption note/Motion switch, Template Variables, Compare empty state & Error countdown', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, keys: [], providers: [], models: [] }),
      })
    );

    useWorkspaceStore.setState({
      mode: 'compare',
      budgetCapUsd: 1.0,
      sessionTokens: 1500,
      sessionCostUsd: 0.85,
      usageEvents: [
        {
          id: 'u-1',
          threadId: 't-1',
          modelId: 'gemini-4-hydrogen',
          inputTokens: 500,
          outputTokens: 1000,
          cachedTokens: 0,
          costUsd: 0.85,
          createdAt: '2026-12-04T12:00:00.000Z',
        },
      ],
    });

    expect(
      extractTemplateVariables('Test {{language}} with {{framework}}')
    ).toEqual(['language', 'framework']);

    const { rerender } = render(
      <TooltipProvider>
        <UsageDashboardTab />
        <PromptPresetsManager />
        <ErrorFallbackBanner errorMessage="429 Rate limit reached retry after 20s" />
        <NewThreadPage />
      </TooltipProvider>
    );

    expect(screen.getByText(/Approaching monthly budget cap: 85%/i)).toBeInTheDocument();
    expect(screen.getByText('Provider Rate Limit Reached')).toBeInTheDocument();
    expect(screen.getByText('Retry in 20s')).toBeInTheDocument();
    expect(screen.getByLabelText('Setup checklist')).toBeInTheDocument();
    expect(screen.getByText(/SPLIT ARENA/i)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Dismiss setup checklist'));
    expect(useWorkspaceStore.getState().setupChecklistDismissed).toBe(true);

    rerender(
      <TooltipProvider>
        <SettingsPage />
      </TooltipProvider>
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Keys' }));
    expect(
      screen.getByText(/How your keys are protected \(AES-256-GCM/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Appearance' }));
    const motionSwitch = screen.getByRole('switch', {
      name: /toggle ambient background motion/i,
    });
    expect(motionSwitch).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(motionSwitch);
    expect(useWorkspaceStore.getState().ambientMotion).toBe(false);

    render(
      <PresetVariablesModal
        preset={{
          id: 'p-var',
          command: '/rev',
          title: 'Var Test',
          mode: 'chat',
          prompt: 'Check {{target}}',
        }}
        onApply={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByLabelText('{{target}}')).toBeInTheDocument();
  });
});
