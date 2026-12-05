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
        'gemini-3.5-flash',
        'gemini-3.5-flash-lite',
        'claude-sonnet-5-5',
      ],
      liveFetchedModels: [
        {
          id: 'claude-sonnet-5-5',
          name: 'Claude Sonnet 5.5',
          provider: 'anthropic',
          contextWindow: 200_000,
        },
        {
          id: 'claude-opus-5-5',
          name: 'Claude Opus 5.5',
          provider: 'anthropic',
          contextWindow: 200_000,
        },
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

  it('renders honest status pills and disables unkeyed models unless Demo Preview Mode is active', () => {
    useWorkspaceStore.setState({
      mode: 'chat',
      demoPreviewMode: false,
      connectedProviders: ['gemini'],
      providerStatuses: {},
    });
    render(
      <TooltipProvider>
        <ModelPickerPopover onSwitchToStudio={vi.fn()} />
      </TooltipProvider>
    );

    fireEvent.click(
      screen.getByRole('button', { name: /select ai model/i })
    );

    expect(screen.getAllByText('Available').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Missing Key').length).toBeGreaterThan(0);

    const claudeButtons = screen
      .getAllByRole('button', {
        name: /Claude Sonnet 5\.5/i,
      })
      .filter((b) => !b.getAttribute('aria-label')?.includes('favorites'));
    expect(claudeButtons.length).toBeGreaterThan(0);
    for (const btn of claudeButtons) {
      expect(btn).toBeDisabled();
    }

    const geminiBtn = screen
      .getAllByRole('button', {
        name: /Gemini 3\.5 Flash(?!-Lite)/i,
      })
      .find((b) => !b.getAttribute('aria-label')?.includes('favorites'));
    expect(geminiBtn).toBeDefined();
    expect(geminiBtn).not.toBeDisabled();
  });
});
