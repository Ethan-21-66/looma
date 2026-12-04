import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureTour, TOUR_SLIDES } from '@/components/shell/FeatureTour';
import { TopBar } from '@/components/shell/TopBar';
import { MediaGeneratorForm } from '@/components/studio/MediaGeneratorForm';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSub,
  DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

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
  }) => (when === 'signed-in' ? <>{children}</> : null),
  SignInButton: ({ children }: { children?: React.ReactNode }) => (
    <>{children ?? <button type="button">Sign in</button>}</>
  ),
  SignUpButton: ({ children }: { children?: React.ReactNode }) => (
    <>{children ?? <button type="button">Sign up</button>}</>
  ),
  UserButton: () => <div data-testid="clerk-user-button" />,
}));

describe('Phase 1 Editorial & Z-Index Polish', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      activeModel: 'gemini-4-hydrogen',
      mode: 'chat',
      isCanvasOpen: false,
      activeThreadId: 't-empty',
      messagesByThread: { 't-empty': [] },
      sessionTokens: 420,
      sessionCostUsd: 0.002,
      isTourOpen: false,
      tourStep: 0,
    });
  });

  it('renders 0% width on TopBar thread context fill when contextRatio is 0', () => {
    render(
      <TooltipProvider>
        <TopBar />
      </TooltipProvider>
    );

    const hudTrigger = screen.getByTitle(
      /inspect session tokens, cost & context window/i
    );
    fireEvent.click(hudTrigger);

    const fillBar = screen.getByTestId('thread-context-fill');
    expect(fillBar).toHaveStyle({ width: '0%' });
  });

  it('gives MediaGeneratorForm unmistakable neutral-gray disabled Generate button & crisp aspect chips', () => {
    render(
      <TooltipProvider>
        <MediaGeneratorForm />
      </TooltipProvider>
    );

    const generateBtn = screen.getByRole('button', {
      name: /generate image/i,
    });
    expect(generateBtn).toBeDisabled();
    expect(generateBtn.className).toContain('disabled:opacity-45');
    expect(generateBtn.className).toContain('disabled:bg-[var(--bg-subtle)]');
    expect(generateBtn.className).toContain('disabled:pointer-events-none');

    const ratio16x9 = screen.getByRole('button', { name: '16:9' });
    const ratio1x1 = screen.getByRole('button', { name: '1:1' });
    expect(ratio16x9).toHaveAttribute('aria-pressed', 'true');
    expect(ratio1x1).toHaveAttribute('aria-pressed', 'false');
    expect(ratio1x1.className).toContain('bg-[var(--bg-subtle)]');
    fireEvent.click(ratio1x1);
    expect(ratio1x1).toHaveAttribute('aria-pressed', 'true');
  });

  it('enforces single z-index scale and opaque surfaces across Popover, DropdownMenu, Dialog, Sheet, and FeatureTour', () => {
    const { unmount } = render(
      <TooltipProvider>
        <Popover open>
          <PopoverContent data-testid="test-popover">Popover Body</PopoverContent>
        </Popover>
        <DropdownMenu open>
          <DropdownMenuContent data-testid="test-dropdown">
            <span>Menu Body</span>
            <DropdownMenuSub open>
              <DropdownMenuSubContent data-testid="test-subdropdown">
                <span>Sub Body</span>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
        <Dialog open>
          <DialogContent data-testid="test-dialog">
            <DialogTitle>Dialog Title</DialogTitle>
          </DialogContent>
        </Dialog>
        <Sheet open>
          <SheetContent data-testid="test-sheet">
            <SheetTitle>Sheet Title</SheetTitle>
          </SheetContent>
        </Sheet>
        <Tooltip open>
          <TooltipTrigger render={<button type="button">Tip</button>} />
          <TooltipContent data-testid="test-tooltip">Tooltip Body</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );

    const popover = screen.getByTestId('test-popover');
    expect(popover.className).toContain('z-40');
    expect(popover.className).toContain('bg-[var(--bg-surface)]');

    const dropdown = screen.getByTestId('test-dropdown');
    expect(dropdown.className).toContain('z-40');
    expect(dropdown.className).toContain('bg-[var(--bg-surface)]');

    const subDropdown = screen.getByTestId('test-subdropdown');
    expect(subDropdown.className).toContain('z-40');
    expect(subDropdown.className).toContain('bg-[var(--bg-surface)]');

    const dialog = screen.getByTestId('test-dialog');
    expect(dialog.className).toContain('z-50');
    expect(dialog.className).toContain('bg-[var(--bg-surface)]');

    const sheet = screen.getByTestId('test-sheet');
    expect(sheet.className).toContain('z-30');
    expect(sheet.className).toContain('bg-[var(--bg-surface)]');

    const tooltip = screen.getByTestId('test-tooltip');
    expect(tooltip.className).toContain('z-40');

    unmount();

    useWorkspaceStore.setState({ isTourOpen: true, tourStep: 0 });
    render(
      <TooltipProvider>
        <FeatureTour />
      </TooltipProvider>
    );

    const tourDialog = screen.getByRole('dialog', {
      name: TOUR_SLIDES[0].title,
    });
    expect(tourDialog.className).toContain('z-[60]');
  });
});
