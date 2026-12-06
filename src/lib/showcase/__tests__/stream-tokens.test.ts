import { describe, expect, it } from 'vitest';
import {
  blocksToPlainText,
  countBlocksChars,
  sliceStreamBlocks,
  type StreamBlock,
} from '../stream-tokens';

const SAMPLE_BLOCKS: StreamBlock[] = [
  {
    type: 'heading',
    segments: [{ text: 'Orchestrated Route Plan', style: 'plain' }],
  },
  {
    type: 'ordered-list',
    items: [
      [
        { text: 'Pre-stream admission:', style: 'bold' },
        { text: ' Acquire a lease (', style: 'plain' },
        { text: 'MAX_CONCURRENT_STREAMS = 2', style: 'code' },
        { text: ') before opening the stream.', style: 'plain' },
      ],
      [
        { text: 'Pre-first-token failover:', style: 'bold' },
        { text: ' Prime inside ', style: 'plain' },
        { text: '12s', style: 'code' },
        { text: ' and fail over on ', style: 'plain' },
        { text: '429', style: 'code' },
        { text: '.', style: 'plain' },
      ],
    ],
  },
];

describe('pre-tokenized showcase stream slicing', () => {
  it('never emits raw markdown syntax (** or `) at any character offset', () => {
    const total = countBlocksChars(SAMPLE_BLOCKS);
    expect(total).toBeGreaterThan(50);

    for (let budget = 0; budget <= total; budget += 1) {
      const sliced = sliceStreamBlocks(SAMPLE_BLOCKS, budget);
      const renderedText = blocksToPlainText(sliced);
      expect(renderedText).not.toContain('**');
      expect(renderedText).not.toContain('`');
    }
  });

  it('preserves segment styles cleanly across partial slices', () => {
    const partial = sliceStreamBlocks(SAMPLE_BLOCKS, 45);
    expect(partial[0]).toEqual({
      type: 'heading',
      segments: [{ text: 'Orchestrated Route Plan', style: 'plain' }],
    });
    expect(partial[1]?.type).toBe('ordered-list');
    if (partial[1]?.type === 'ordered-list') {
      expect(partial[1].items[0]?.[0]).toEqual({
        text: 'Pre-stream admission:',
        style: 'bold',
      });
    }
  });

  it('streams inline code pills as complete atomic units only (never partial letter-by-letter)', () => {
    const total = countBlocksChars(SAMPLE_BLOCKS);
    const fullCodeTokens = new Set(['MAX_CONCURRENT_STREAMS = 2', '12s', '429']);

    for (let budget = 0; budget <= total; budget += 1) {
      const sliced = sliceStreamBlocks(SAMPLE_BLOCKS, budget);
      for (const block of sliced) {
        const segLists =
          block.type === 'heading' || block.type === 'paragraph'
            ? [block.segments]
            : block.items;
        for (const segs of segLists) {
          for (const seg of segs) {
            if (seg.style === 'code') {
              expect(fullCodeTokens.has(seg.text)).toBe(true);
            }
          }
        }
      }
    }
  });
});
