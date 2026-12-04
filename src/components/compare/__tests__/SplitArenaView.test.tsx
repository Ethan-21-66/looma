import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { UnifiedMessage } from '@/types/ai';
import { SplitArenaView } from '../SplitArenaView';
import { SynthesisCard } from '../SynthesisCard';

describe('SplitArenaView & SynthesisCard', () => {
  const columns: UnifiedMessage[] = [
    {
      id: 'col-1',
      threadId: 't-1',
      role: 'assistant',
      content: 'Postgres handles relational integrity and pgvector.',
      modelId: 'gemini-4-hydrogen',
      compareGroupId: 'grp-1',
      attachments: [],
      citations: [
        {
          title: 'Supabase pgvector docs',
          url: 'https://supabase.com/docs/guides/ai',
          snippet: 'Vector search in Postgres',
        },
      ],
      tokenUsage: {
        promptTokens: 20,
        completionTokens: 15,
        estimatedCostUsd: 0.0002,
      },
      createdAt: '2026-11-30T12:00:00.000Z',
    },
    {
      id: 'col-2',
      threadId: 't-1',
      role: 'assistant',
      content: 'SQLite is ideal for local embedded workflows.',
      modelId: 'claude-sonnet-5-5',
      compareGroupId: 'grp-1',
      attachments: [],
      citations: [],
      tokenUsage: {
        promptTokens: 20,
        completionTokens: 12,
        estimatedCostUsd: 0.0003,
      },
      createdAt: '2026-11-30T12:00:00.000Z',
    },
  ];

  it('renders parallel columns, citation pills, and invokes Synthesize Best Answer', () => {
    const onSynthesize = vi.fn();
    render(
      <SplitArenaView columns={columns} onSynthesize={onSynthesize} />
    );

    expect(screen.getByText('Gemini 4 Hydrogen')).toBeInTheDocument();
    expect(screen.getByText('Claude Sonnet 5.5')).toBeInTheDocument();
    expect(screen.getByText('Supabase pgvector docs')).toBeInTheDocument();

    const synthBtn = screen.getByRole('button', {
      name: /synthesize best answer/i,
    });
    fireEvent.click(synthBtn);
    expect(onSynthesize).toHaveBeenCalledTimes(1);
  });

  it('renders SynthesisCard with merged content', () => {
    render(
      <SynthesisCard
        message={{
          ...columns[0],
          id: 'synth-1',
          isSynthesized: true,
          content: 'Merged recommendation: Postgres for cloud multi-tenant apps.',
        }}
      />
    );

    expect(screen.getByText('Synthesized Best Answer')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Merged recommendation: Postgres for cloud multi-tenant apps.'
      )
    ).toBeInTheDocument();
  });
});
