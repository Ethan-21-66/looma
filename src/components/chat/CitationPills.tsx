'use client';

import { ExternalLink, Globe } from 'lucide-react';
import type { CitationRef } from '@/types/ai';

function getDomainLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return rawUrl;
  }
}

export function CitationPills({ citations }: { citations: CitationRef[] }) {
  if (!citations || citations.length === 0) return null;

  return (
    <div
      aria-label="Web citations"
      className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5"
    >
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
        <Globe className="size-3 text-primary" />
        Sources:
      </span>
      {citations.map((citation, idx) => (
        <a
          key={`${citation.url}-${idx}`}
          href={citation.url}
          target="_blank"
          rel="noopener noreferrer"
          title={citation.snippet}
          className="inline-flex max-w-[220px] items-center gap-1 rounded-full border border-border bg-background/70 px-2.5 py-0.5 text-[11px] text-foreground/90 transition-colors hover:border-primary/50 hover:text-primary"
        >
          <span className="font-mono text-[10px] text-primary">
            [{idx + 1}]
          </span>
          <span className="truncate">{citation.title || getDomainLabel(citation.url)}</span>
          <ExternalLink className="size-2.5 shrink-0 opacity-60" />
        </a>
      ))}
    </div>
  );
}
