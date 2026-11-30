import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { UnifiedComposer } from '../UnifiedComposer';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

describe('UnifiedComposer', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      activeModel: 'gemini-2.5-pro',
      compareModels: ['gemini-2.5-pro', 'claude-sonnet-4'],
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
      activeAbortController: null,
    });
  });

  it('renders skeleton state when isLoading is true', () => {
    render(<UnifiedComposer isLoading />);
    expect(screen.getByTestId('unified-composer-skeleton')).toBeInTheDocument();
  });

  it('shows slash command menu when typing "/" and submits message', () => {
    const onSend = vi.fn();
    render(<UnifiedComposer threadKey="t-1" onSendMessage={onSend} />);

    const textarea = screen.getByLabelText(/prompt composer/i);
    fireEvent.change(textarea, { target: { value: '/' } });
    expect(screen.getByText('Slash Commands')).toBeInTheDocument();
    expect(screen.getByText('/compare')).toBeInTheDocument();
    expect(screen.getByText('/search')).toBeInTheDocument();

    fireEvent.click(screen.getByText('/search'));
    expect(useWorkspaceStore.getState().tavilyEnabled).toBe(true);

    fireEvent.change(textarea, { target: { value: 'Hello Looma' } });
    fireEvent.click(screen.getByRole('button', { name: /send message/i }));

    expect(onSend).toHaveBeenCalledWith({
      content: 'Hello Looma',
      files: [],
      tavilyEnabled: true,
      modelId: 'gemini-2.5-pro',
    });
    expect(useWorkspaceStore.getState().drafts['t-1']).toBeUndefined();
  });

  it('shows Stop streaming button while active thread is streaming', () => {
    const stopStreaming = vi.fn();
    useWorkspaceStore.setState({
      streamingThreadId: 't-1',
      stopStreaming,
    });

    render(<UnifiedComposer threadKey="t-1" />);
    const stopBtn = screen.getByRole('button', { name: /stop streaming/i });
    fireEvent.click(stopBtn);
    expect(stopStreaming).toHaveBeenCalledTimes(1);
  });
});
