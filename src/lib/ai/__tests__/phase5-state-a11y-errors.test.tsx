import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalErrorBoundary } from '@/components/shared/LocalErrorBoundary';
import { ErrorFallbackBanner } from '@/components/chat/ErrorFallbackBanner';
import { UnifiedComposer } from '@/components/chat/UnifiedComposer';
import {
  WORKSPACE_CORE_COMMANDS,
  WORKSPACE_SETTINGS_COMMANDS,
} from '@/lib/commands/registry';
import {
  createSafeLocalStorage,
  migrateWorkspaceStoreState,
} from '@/stores/useWorkspaceStore';
import { TooltipProvider } from '@/components/ui/tooltip';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/',
}));

vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: 'user-phase5-test' }),
}));

describe('Phase 5: State Hygiene, Error Boundaries, Registry & Disabled Controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('catches QuotaExceededError cleanly in createSafeLocalStorage without throwing and falls back to memory', () => {
    const throwingStorage = {
      getItem: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      },
      removeItem: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    };

    const safe = createSafeLocalStorage(throwingStorage);
    expect(() => safe.setItem('looma-workspace-store', '{"v":2}')).not.toThrow();
    expect(safe.getItem('looma-workspace-store')).toBe('{"v":2}');
    expect(() => safe.removeItem('looma-workspace-store')).not.toThrow();
    expect(safe.getItem('looma-workspace-store')).toBeNull();
  });

  it('migrates legacy model slugs and caps oversized arrays in migrateWorkspaceStoreState', () => {
    const migrated = migrateWorkspaceStoreState(
      {
        activeModel: 'claude-sonnet-4',
        orchestratorModel: 'gemini-2.5-flash-lite',
        compareModels: ['claude-sonnet-4', 'gpt-4o'],
        threads: [{ id: 't-1', activeModel: 'gemini-4-argon', title: 'Old' }],
        promptHistory: Array.from({ length: 75 }, (_, i) => `p-${i}`),
        routingLogs: Array.from({ length: 120 }, (_, i) => ({ id: `r-${i}` })),
      }
    );

    expect(migrated.activeModel).toBe('gemini-4-hydrogen');
    expect(migrated.orchestratorModel).toBe('gemini-3.5-flash-lite');
    expect(migrated.compareModels).toContain('gemini-4-hydrogen');
    expect(migrated.compareModels).toContain('openai/gpt-oss-120b');
    expect((migrated.threads as Array<{ activeModel: string }>)[0].activeModel).toBe(
      'gemini-4-hydrogen'
    );
    expect((migrated.promptHistory as string[]).length).toBe(50);
    expect((migrated.routingLogs as Array<{ id: string }>).length).toBe(80);
  });

  it('isolates render errors inside LocalErrorBoundary with View Raw Text toggle', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ThrowingChild = () => {
      throw new Error('Malformed Mermaid syntax');
    };

    render(
      <LocalErrorBoundary
        label="Mermaid diagram render failed"
        rawText={'graph TD\n  A-->B'}
      >
        <ThrowingChild />
      </LocalErrorBoundary>
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Mermaid diagram render failed'
    );
    const toggleBtn = screen.getByRole('button', { name: 'View Raw Text' });
    fireEvent.click(toggleBtn);
    expect(screen.getByText(/graph TD/)).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it('disables Voice Dictation with explicit browser-support tooltip when SpeechRecognition is absent', () => {
    render(
      <TooltipProvider>
        <UnifiedComposer threadKey="new" />
      </TooltipProvider>
    );

    const voiceBtn = screen.getByRole('button', {
      name: 'Voice input not supported in this browser',
    });
    expect(voiceBtn).toBeDisabled();
    expect(voiceBtn).toHaveAttribute(
      'title',
      'Voice input not supported in this browser'
    );
  });

  it('keeps requestId inside collapsed Technical Details on ErrorFallbackBanner and keeps unified command registry entries complete', () => {
    render(
      <ErrorFallbackBanner
        errorMessage="Upstream 503 failure"
        requestId="req-phase5-trace-1"
      />
    );
    expect(screen.queryByText(/req-phase5-trace-1/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /details/i }));
    expect(screen.getByText(/req-phase5-trace-1/)).toBeInTheDocument();

    expect(WORKSPACE_CORE_COMMANDS.length).toBeGreaterThanOrEqual(7);
    expect(WORKSPACE_SETTINGS_COMMANDS.length).toBeGreaterThanOrEqual(4);
    expect(WORKSPACE_SETTINGS_COMMANDS.some((c) => c.href === '/settings?tab=data-privacy')).toBe(true);
  });
});
