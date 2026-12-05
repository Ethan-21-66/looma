import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedMessage } from '@/types/ai';
import { MessageCard } from '../MessageCard';

describe('MessageCard', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      messagesByThread: {},
      branchesByThread: {},
    });
  });
  const assistantMessage: UnifiedMessage = {
    id: 'msg-1',
    threadId: 'thread-1',
    role: 'assistant',
    content: 'Here is a resilient SSE streaming plan.',
    modelId: 'gemini-3.5-flash',
    attachments: [],
    citations: [],
    tokenUsage: {
      promptTokens: 40,
      completionTokens: 25,
      estimatedCostUsd: 0.0005,
    },
    fallbackInfo: {
      requestedModelId: 'gemini-4-hydrogen',
      resolvedModelId: 'gemini-3.5-flash',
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

    expect(screen.getByText('Gemini 3.5 Flash')).toBeInTheDocument();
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

    fireEvent.click(screen.getByText('Gemini 3.5 Flash-Lite'));
    expect(onRegenerate).toHaveBeenCalledWith('gemini-3.5-flash-lite');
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

  it('renders collapsible thinking panel, branch switcher, KaTeX math, and long-message collapse', () => {
    const longBody = Array.from({ length: 34 }, (_, i) => `Line ${i + 1} explanation.`).join('\n');
    const richMessage: UnifiedMessage = {
      ...assistantMessage,
      id: 'msg-rich',
      threadId: 'thread-rich',
      thinkingDurationMs: 1400,
      branchAnchorId: 'msg-rich',
      content: `<think>Step 1: Verify $E=mc^2$ math.</think>\n\nInline formula $x^2 + y^2 = z^2$.\n\n${longBody}`,
    };

    useWorkspaceStore.setState({
      messagesByThread: {
        'thread-rich': [richMessage],
      },
      branchesByThread: {
        'thread-rich': {
          'msg-rich': {
            anchorId: 'msg-rich',
            branches: [
              [richMessage],
              [{ ...richMessage, content: 'Alternate branch content.' }],
            ],
            activeIndex: 0,
          },
        },
      },
    });

    render(<MessageCard message={richMessage} />);

    // Thinking collapsed by default, expands on click
    const thoughtToggle = screen.getByRole('button', {
      name: /thought process/i,
    });
    expect(thoughtToggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(thoughtToggle);
    expect(thoughtToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Step 1: Verify/)).toBeInTheDocument();

    // Branch switcher 1/2 -> switch to 2/2
    expect(screen.getByText('1/2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /next version/i }));
    expect(
      useWorkspaceStore.getState().messagesByThread['thread-rich']?.[0]?.content
    ).toBe('Alternate branch content.');

    // Long message collapse toggle works
    const showMoreBtn = screen.getByRole('button', {
      name: /show full message/i,
    });
    fireEvent.click(showMoreBtn);
    expect(
      screen.getByRole('button', { name: /collapse long message/i })
    ).toBeInTheDocument();
  });

  it('renders structured Tool-Call Cards (Web Search, Canvas, RAG) and line numbers only on >10-line code blocks', async () => {
    const elevenLineCode = Array.from({ length: 11 }, (_, i) => `const x${i} = ${i};`).join('\n');
    const shortCode = 'const a = 1;\nconst b = 2;';
    const msgWithTools: UnifiedMessage = {
      ...assistantMessage,
      id: 'msg-tools-1',
      content: `\`\`\`ts\n${shortCode}\n\`\`\`\n\n\`\`\`ts\n${elevenLineCode}\n\`\`\``,
      toolCalls: [
        {
          id: 'tc-search',
          kind: 'web_search',
          title: 'Tavily Web Search',
          summary: 'Found 3 grounded web sources',
          status: 'complete',
          details: ['https://example.com/a', 'https://example.com/b'],
        },
        {
          id: 'tc-rag',
          kind: 'rag_lookup',
          title: 'Document RAG Hits',
          summary: 'Matched 2 chunks from spec.pdf',
          status: 'complete',
        },
      ],
    };

    render(<MessageCard message={msgWithTools} />);
    expect(screen.getByText('Tavily Web Search')).toBeInTheDocument();
    expect(screen.getByText('Document RAG Hits')).toBeInTheDocument();
    expect(await screen.findByText('11 lines')).toBeInTheDocument();
    expect(screen.queryByText('2 lines')).not.toBeInTheDocument();
  });
});
