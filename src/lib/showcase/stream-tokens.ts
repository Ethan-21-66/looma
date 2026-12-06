export type StreamSegmentStyle = 'plain' | 'bold' | 'code';

export interface StreamSegment {
  text: string;
  style: StreamSegmentStyle;
}

export type StreamBlock =
  | { type: 'heading'; segments: StreamSegment[] }
  | { type: 'paragraph'; segments: StreamSegment[] }
  | { type: 'ordered-list'; items: StreamSegment[][] }
  | { type: 'bullet-list'; items: StreamSegment[][] };

export function countSegmentsChars(segments: readonly StreamSegment[]): number {
  let total = 0;
  for (const seg of segments) {
    total += seg.text.length;
  }
  return total;
}

export function sliceStreamSegments(
  segments: readonly StreamSegment[],
  maxChars: number
): StreamSegment[] {
  if (maxChars <= 0) return [];
  const out: StreamSegment[] = [];
  let remaining = maxChars;

  for (const seg of segments) {
    if (remaining <= 0) break;
    if (seg.text.length <= remaining) {
      out.push(seg);
      remaining -= seg.text.length;
    } else if (seg.style === 'code') {
      // Inline code pills render ONLY as complete atomic units (never letter-by-letter, zero reflow)
      remaining = 0;
      break;
    } else {
      out.push({
        text: seg.text.slice(0, remaining),
        style: seg.style,
      });
      remaining = 0;
    }
  }

  return out;
}

export function countBlocksChars(blocks: readonly StreamBlock[]): number {
  let total = 0;
  for (const block of blocks) {
    if (block.type === 'heading' || block.type === 'paragraph') {
      total += countSegmentsChars(block.segments);
    } else {
      for (const item of block.items) {
        total += countSegmentsChars(item);
      }
    }
  }
  return total;
}

export function sliceStreamBlocks(
  blocks: readonly StreamBlock[],
  maxChars: number
): StreamBlock[] {
  if (maxChars <= 0) return [];
  const out: StreamBlock[] = [];
  let remaining = maxChars;

  for (const block of blocks) {
    if (remaining <= 0) break;

    if (block.type === 'heading' || block.type === 'paragraph') {
      const sliced = sliceStreamSegments(block.segments, remaining);
      if (sliced.length > 0) {
        out.push({ type: block.type, segments: sliced });
        remaining -= countSegmentsChars(sliced);
      }
      continue;
    }

    const slicedItems: StreamSegment[][] = [];
    for (const item of block.items) {
      if (remaining <= 0) break;
      const sliced = sliceStreamSegments(item, remaining);
      if (sliced.length > 0) {
        slicedItems.push(sliced);
        remaining -= countSegmentsChars(sliced);
      }
    }
    if (slicedItems.length > 0) {
      out.push({ type: block.type, items: slicedItems });
    }
  }

  return out;
}

export function blocksToPlainText(blocks: readonly StreamBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'heading' || block.type === 'paragraph') {
      parts.push(block.segments.map((s) => s.text).join(''));
    } else {
      for (const item of block.items) {
        parts.push(item.map((s) => s.text).join(''));
      }
    }
  }
  return parts.join(' ');
}
