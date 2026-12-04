'use client';

import { memo, useEffect, useId, useState } from 'react';
import { useTheme } from 'next-themes';
import { Check, Code2, Copy, Eye, Layers, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { sanitizeSvgWithDomPurify } from '@/lib/security/sanitize';
import type { ArtifactType } from '@/types/database';

function MermaidBlockImpl({
  content,
  onOpenInCanvas,
}: {
  content: string;
  onOpenInCanvas?: (params: {
    title: string;
    artifactType: ArtifactType;
    language: string;
    content: string;
  }) => void;
}) {
  const { resolvedTheme } = useTheme();
  const rawId = useId();
  const safeId = `mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [svg, setSvg] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const trimmed = content.trim();
    if (!trimmed) {
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const mermaidModule = await import('mermaid');
        const mermaid = mermaidModule.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: resolvedTheme === 'dark' ? 'dark' : 'neutral',
          fontFamily: 'inherit',
        });
        const rendered = await mermaid.render(
          `${safeId}-${Date.now()}`,
          trimmed
        );
        if (!cancelled) {
          setSvg(sanitizeSvgWithDomPurify(rendered.svg));
          setRenderError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setSvg('');
          setRenderError(
            err instanceof Error
              ? err.message
              : 'Diagram syntax incomplete or invalid'
          );
        }
      }
    }, 140);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [content, resolvedTheme, safeId]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const hasContent = content.trim().length > 0;
  const visibleSvg = hasContent ? svg : '';
  const visibleError = hasContent ? renderError : null;

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px]">
        <span className="flex items-center gap-1.5 font-mono uppercase tracking-wider text-[var(--text-secondary)]">
          <Code2 className="size-3.5 text-[var(--accent-primary)]" />
          <span>MERMAID DIAGRAM</span>
        </span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setShowSource((prev) => !prev)}
            aria-label={showSource ? 'View rendered diagram' : 'View Mermaid source'}
            className="h-6 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {showSource ? (
              <>
                <Eye className="size-3" />
                <span>Diagram</span>
              </>
            ) : (
              <>
                <Code2 className="size-3" />
                <span>Source</span>
              </>
            )}
          </Button>
          {onOpenInCanvas && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() =>
                onOpenInCanvas({
                  title: 'Mermaid Diagram',
                  artifactType: 'diagram',
                  language: 'mermaid',
                  content,
                })
              }
              aria-label="Open diagram in Canvas"
              className="h-6 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Layers className="size-3 text-[var(--accent-primary)]" />
              <span>Canvas</span>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => void handleCopy()}
            aria-label="Copy Mermaid diagram source"
            className="h-6 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {copied ? (
              <>
                <Check
                  className="size-3"
                  style={{ color: 'var(--status-live)' }}
                />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="size-3" />
                <span>Copy</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {showSource || !visibleSvg ? (
        <div className="p-3">
          {visibleError && !showSource && (
            <div className="mb-2 flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span className="truncate">
                Showing Mermaid source ({visibleError})
              </span>
            </div>
          )}
          <pre className="overflow-x-auto font-mono text-[12px] leading-relaxed text-[var(--text-primary)]">
            <code>{content}</code>
          </pre>
        </div>
      ) : (
        <div
          className="flex items-center justify-center overflow-x-auto bg-[var(--bg-surface)] p-4"
          dangerouslySetInnerHTML={{ __html: visibleSvg }}
        />
      )}
    </div>
  );
}

export const MermaidBlock = memo(MermaidBlockImpl);
