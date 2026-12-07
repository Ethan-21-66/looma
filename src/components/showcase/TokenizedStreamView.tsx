'use client';

import { Fragment } from 'react';
import type { StreamBlock, StreamSegment } from '@/lib/showcase/stream-tokens';

export function TokenizedSegments({
  segments,
}: {
  segments: readonly StreamSegment[];
}) {
  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.style === 'bold') {
          return (
            <strong
              key={idx}
              className="font-semibold text-[var(--text-primary)]"
            >
              {seg.text}
            </strong>
          );
        }
        if (seg.style === 'code') {
          return (
            <code
              key={`${idx}-${seg.text}`}
              className="loom-pill-in inline break-words whitespace-normal rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-xs leading-snug text-[var(--accent-text)] [box-decoration-break:clone] sm:whitespace-nowrap"
            >
              {seg.text}
            </code>
          );
        }
        return <Fragment key={idx}>{seg.text}</Fragment>;
      })}
    </>
  );
}

export function TokenizedStreamView({
  blocks,
}: {
  blocks: readonly StreamBlock[];
}) {
  return (
    <div className="space-y-2.5 text-xs leading-relaxed text-[var(--text-primary)] sm:text-[13px]">
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          return (
            <h3
              key={idx}
              className="font-mono text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
            >
              <TokenizedSegments segments={block.segments} />
            </h3>
          );
        }

        if (block.type === 'ordered-list') {
          return (
            <ol key={idx} className="list-decimal space-y-1.5 pl-5">
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="text-[var(--text-secondary)]">
                  <TokenizedSegments segments={item} />
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === 'bullet-list') {
          return (
            <ul key={idx} className="list-disc space-y-1.5 pl-4">
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="text-[var(--text-secondary)]">
                  <TokenizedSegments segments={item} />
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={idx} className="text-[var(--text-secondary)]">
            <TokenizedSegments segments={block.segments} />
          </p>
        );
      })}
    </div>
  );
}
