import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { ModelPickerPopover } from '../ModelPickerPopover';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

describe('ModelPickerPopover', () => {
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
      connectedProviders: ['gemini'],
    });
  });

  it('renders wide 480px catalog with Fast badges and relative price tiers', () => {
    render(
      <TooltipProvider>
        <ModelPickerPopover onSwitchToStudio={vi.fn()} />
      </TooltipProvider>
    );

    fireEvent.click(
      screen.getByRole('button', { name: /select ai model/i })
    );
    expect(screen.getByPlaceholderText(/search models/i)).toBeInTheDocument();
    expect(screen.getAllByText('Fast').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^\${1,3}$/).length).toBeGreaterThan(0);
  });

  it('shows Pick up to 4 (4/4) counter and disables extra checkboxes when 4 compare models are selected', () => {
    useWorkspaceStore.setState({ mode: 'compare' });
    render(
      <TooltipProvider>
        <ModelPickerPopover onSwitchToStudio={vi.fn()} />
      </TooltipProvider>
    );

    fireEvent.click(
      screen.getByRole('button', { name: /select compare models/i })
    );
    expect(screen.getByText(/Pick up to 4 \(4\/4\)/i)).toBeInTheDocument();

    const opusOption = screen.getByRole('button', {
      name: /Claude Opus 5\.5/i,
    });
    expect(opusOption).toBeDisabled();
  });
});
