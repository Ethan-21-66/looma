import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { UnifiedMessage } from '@/types/ai';
import { MessageCard } from '../MessageCard';

describe('MessageCard', () => {
  const assistantMessage: UnifiedMessage = {
    id: 'msg-1',
    threadId: 'thread-1',
    role: 'assistant',
    content: 'Here is a resilient SSE streaming plan.',
    modelId: 'claude-sonnet-5-5',
    attachments: [],
    citations: [],
    tokenUsage: {
      promptTokens: 40,
      completionTokens: 25,
      estimatedCostUsd: 0.0005,
    },
    fallbackInfo: {
      requestedModelId: 'gemini-4-carbon',
      resolvedModelId: 'claude-sonnet-5-5',
      reason: '429 rate limit',
    },
    createdAt: '2026-11-30T12:00:00.000Z',
  };

  it('renders model badge, fallback indicator, token info, and copy button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: { writeText },
    });

    render(
      <MessageCard
        message={assistantMessage}
        onRegenerate={vi.fn()}
      />
    );

    expect(screen.getByText('Claude Sonnet 5.5')).toBeInTheDocument();
    expect(screen.getByText(/fallback/i)).toBeInTheDocument();
    expect(screen.getByText(/65 tok/i)).toBeInTheDocument();
    expect(
      screen.getByText('Here is a resilient SSE streaming plan.')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /copy message/i }));
    expect(writeText).toHaveBeenCalledWith(
      'Here is a resilient SSE streaming plan.'
    );
  });

  it('opens Regenerate with dropdown and invokes onRegenerate with selected model', () => {
    const onRegenerate = vi.fn();
    render(
      <MessageCard message={assistantMessage} onRegenerate={onRegenerate} />
    );

    const regenBtn = screen.getByRole('button', {
      name: /regenerate with model/i,
    });
    fireEvent.click(regenBtn);
    expect(screen.getAllByText('Regenerate with…').length).toBeGreaterThanOrEqual(
      2
    );

    fireEvent.click(screen.getByText('Gemini 3.8 Flash'));
    expect(onRegenerate).toHaveBeenCalledWith('gemini-3.8-flash');
  });

  it('renders user message bubble without assistant controls', () => {
    render(
      <MessageCard
        message={{
          ...assistantMessage,
          id: 'msg-user',
          role: 'user',
          content: 'Build Looma Slice 2',
          modelId: null,
          tokenUsage: null,
          fallbackInfo: null,
        }}
      />
    );

    expect(screen.getByText('Build Looma Slice 2')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /regenerate with/i })
    ).not.toBeInTheDocument();
  });
});
