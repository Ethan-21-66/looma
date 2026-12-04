'use client';

import { memo, useEffect, useId, useState } from 'react';
import {
  Code2,
  Eye,
  Film,
  ImageIcon,
  Monitor,
  Moon,
  MousePointerClick,
  Smartphone,
  Sun,
  Tablet,
} from 'lucide-react';
import { buildSandboxedSrcDoc } from '@/lib/security/sanitize';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedArtifact } from '@/types/ai';

function MarkdownRenderer({ content }: { content: string }) {
  const lines = content.split('\n');
  const blocks: Array<{ kind: string; text: string; key: number }> = [];
  let inCode = false;
  let codeLines: string[] = [];

  lines.forEach((line, idx) => {
    if (line.startsWith('```')) {
      if (inCode) {
        blocks.push({ kind: 'code', text: codeLines.join('\n'), key: idx });
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      return;
    }
    if (inCode) {
      codeLines.push(line);
      return;
    }
    if (line.startsWith('### ')) {
      blocks.push({ kind: 'h3', text: line.slice(4), key: idx });
    } else if (line.startsWith('## ')) {
      blocks.push({ kind: 'h2', text: line.slice(3), key: idx });
    } else if (line.startsWith('# ')) {
      blocks.push({ kind: 'h1', text: line.slice(2), key: idx });
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      blocks.push({ kind: 'li', text: line.slice(2), key: idx });
    } else if (line.trim() !== '') {
      blocks.push({ kind: 'p', text: line, key: idx });
    }
  });

  if (inCode && codeLines.length > 0) {
    blocks.push({
      kind: 'code',
      text: codeLines.join('\n'),
      key: lines.length,
    });
  }

  return (
    <div className="space-y-2 rounded-xl border border-border bg-background p-4 text-sm leading-relaxed">
      {blocks.map((block) => {
        if (block.kind === 'h1') {
          return (
            <h1 key={block.key} className="text-lg font-bold tracking-tight">
              {block.text}
            </h1>
          );
        }
        if (block.kind === 'h2') {
          return (
            <h2 key={block.key} className="pt-2 text-base font-semibold">
              {block.text}
            </h2>
          );
        }
        if (block.kind === 'h3') {
          return (
            <h3 key={block.key} className="pt-1 text-sm font-semibold">
              {block.text}
            </h3>
          );
        }
        if (block.kind === 'li') {
          return (
            <div key={block.key} className="flex gap-2 pl-2">
              <span className="text-primary">•</span>
              <span>{block.text}</span>
            </div>
          );
        }
        if (block.kind === 'code') {
          return (
            <pre
              key={block.key}
              className="overflow-x-auto rounded-lg border border-border bg-muted/60 p-3 font-mono text-xs"
            >
              <code>{block.text}</code>
            </pre>
          );
        }
        return (
          <p key={block.key} className="text-foreground/90">
            {block.text}
          </p>
        );
      })}
    </div>
  );
}

function MermaidDiagramPreview({ source }: { source: string }) {
  const reactId = useId().replace(/:/g, '');
  const [svgMarkup, setSvgMarkup] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function renderDiagram() {
      try {
        const mermaidModule = await import('mermaid');
        const mermaid = mermaidModule.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'neutral',
        });
        const { svg } = await mermaid.render(`looma-mmd-${reactId}`, source);
        if (active) {
          setSvgMarkup(svg);
          setRenderError(null);
        }
      } catch (err) {
        if (active) {
          setRenderError(
            err instanceof Error ? err.message : 'Diagram render error'
          );
        }
      }
    }
    void renderDiagram();
    return () => {
      active = false;
    };
  }, [reactId, source]);

  if (renderError) {
    return (
      <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
        <p className="font-medium text-amber-600 dark:text-amber-300">
          Mermaid source preview ({renderError})
        </p>
        <pre className="overflow-x-auto font-mono text-[11px]">{source}</pre>
      </div>
    );
  }

  if (!svgMarkup) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-background text-xs text-muted-foreground">
        Rendering diagram…
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-white p-4">
      <iframe
        title="Mermaid Diagram Preview"
        sandbox=""
        srcDoc={`<!DOCTYPE html><html><body style="margin:0;display:flex;justify-content:center;align-items:center;">${svgMarkup}</body></html>`}
        className="h-64 w-full border-0"
      />
    </div>
  );
}

function CanvasPreviewImpl({ artifact }: { artifact: UnifiedArtifact }) {
  const [viewMode, setViewMode] = useState<'preview' | 'source'>('preview');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');
  const [inspectMode, setInspectMode] = useState(false);

  const appendCanvasConsoleLog = useWorkspaceStore(
    (s) => s.appendCanvasConsoleLog
  );
  const setCanvasSelectedSnippet = useWorkspaceStore(
    (s) => s.setCanvasSelectedSnippet
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            source?: string;
            kind?: string;
            level?: 'log' | 'warn' | 'error';
            message?: string;
            snippet?: string;
          }
        | null
        | undefined;
      if (!data || data.source !== 'looma-canvas') return;
      if (data.kind === 'console' && data.message) {
        appendCanvasConsoleLog(data.level ?? 'log', data.message);
      } else if (data.kind === 'element-select' && data.snippet) {
        setCanvasSelectedSnippet(data.snippet);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [appendCanvasConsoleLog, setCanvasSelectedSnippet]);

  const content = artifact.content ?? '';

  if (artifact.artifactType === 'image' && artifact.mediaUrl) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ImageIcon className="size-3.5 text-primary" />
          <span>Generated Image Asset</span>
        </div>
        <div className="overflow-hidden rounded-xl border border-border bg-background">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={artifact.mediaUrl}
            alt={artifact.title}
            className="h-auto w-full object-contain"
          />
        </div>
      </div>
    );
  }

  if (artifact.artifactType === 'video' && artifact.mediaUrl) {
    const isSvgMock = artifact.mediaUrl.startsWith('data:image/svg+xml');
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Film className="size-3.5 text-primary" />
          <span>Generated Video Asset</span>
        </div>
        <div className="overflow-hidden rounded-xl border border-border bg-background">
          {isSvgMock ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={artifact.mediaUrl}
                alt={artifact.title}
                className="h-auto w-full object-contain"
              />
            </>
          ) : (
            <video
              src={artifact.mediaUrl}
              controls
              className="h-auto w-full"
            />
          )}
        </div>
      </div>
    );
  }

  if (artifact.artifactType === 'html') {
    const viewportWidthClass =
      viewport === 'mobile'
        ? 'w-[375px] max-w-full mx-auto'
        : viewport === 'tablet'
          ? 'w-[768px] max-w-full mx-auto'
          : 'w-full';

    return (
      <div className="flex h-full min-h-[380px] flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-xs text-muted-foreground">
            Sandboxed HTML Widget
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {viewMode === 'preview' && (
              <>
                <div className="flex items-center rounded-md border border-border bg-background/80 p-0.5">
                  <button
                    type="button"
                    aria-label="Mobile viewport preview"
                    title="Mobile (375px)"
                    onClick={() => setViewport('mobile')}
                    className={cn(
                      'rounded p-1 transition-colors',
                      viewport === 'mobile'
                        ? 'bg-muted text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Smartphone className="size-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Tablet viewport preview"
                    title="Tablet (768px)"
                    onClick={() => setViewport('tablet')}
                    className={cn(
                      'rounded p-1 transition-colors',
                      viewport === 'tablet'
                        ? 'bg-muted text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Tablet className="size-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Desktop viewport preview"
                    title="Desktop (100%)"
                    onClick={() => setViewport('desktop')}
                    className={cn(
                      'rounded p-1 transition-colors',
                      viewport === 'desktop'
                        ? 'bg-muted text-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Monitor className="size-3" />
                  </button>
                </div>

                <Button
                  type="button"
                  variant={previewTheme === 'dark' ? 'secondary' : 'ghost'}
                  size="icon-xs"
                  onClick={() =>
                    setPreviewTheme((t) => (t === 'light' ? 'dark' : 'light'))
                  }
                  aria-label="Toggle preview light/dark mode"
                  title={`Preview theme: ${previewTheme}`}
                >
                  {previewTheme === 'dark' ? (
                    <Moon className="size-3" />
                  ) : (
                    <Sun className="size-3" />
                  )}
                </Button>

                <Button
                  type="button"
                  variant={inspectMode ? 'secondary' : 'ghost'}
                  size="xs"
                  onClick={() => setInspectMode((v) => !v)}
                  aria-label="Click to select element in preview"
                  title="Click element in preview to send to AI editor"
                  className={cn(
                    'gap-1 text-[11px]',
                    inspectMode && 'text-[var(--accent-primary)]'
                  )}
                >
                  <MousePointerClick className="size-3" />
                  Select
                </Button>
              </>
            )}

            <Button
              variant={viewMode === 'preview' ? 'secondary' : 'ghost'}
              size="xs"
              onClick={() => setViewMode('preview')}
              className="gap-1 text-[11px]"
            >
              <Eye className="size-3" />
              Preview
            </Button>
            <Button
              variant={viewMode === 'source' ? 'secondary' : 'ghost'}
              size="xs"
              onClick={() => setViewMode('source')}
              className="gap-1 text-[11px]"
            >
              <Code2 className="size-3" />
              Source
            </Button>
          </div>
        </div>

        {viewMode === 'preview' ? (
          <div className="flex min-h-[340px] flex-1 overflow-auto rounded-xl border border-border bg-muted/20 p-1">
            <iframe
              title={artifact.title}
              sandbox="allow-scripts"
              srcDoc={buildSandboxedSrcDoc(content, {
                theme: previewTheme,
                inspectMode,
              })}
              className={cn(
                'min-h-[340px] h-full flex-1 rounded-lg border border-border bg-white transition-all',
                viewportWidthClass
              )}
            />
          </div>
        ) : (
          <pre className="min-h-[340px] flex-1 overflow-auto rounded-xl border border-border bg-background p-3.5 font-mono text-xs leading-relaxed">
            <code>{content}</code>
          </pre>
        )}
      </div>
    );
  }

  if (artifact.artifactType === 'diagram') {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Mermaid Diagram</span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() =>
              setViewMode((prev) => (prev === 'preview' ? 'source' : 'preview'))
            }
            className="text-[11px]"
          >
            {viewMode === 'preview' ? 'View Source' : 'View Diagram'}
          </Button>
        </div>
        {viewMode === 'preview' ? (
          <MermaidDiagramPreview source={content} />
        ) : (
          <pre className="overflow-x-auto rounded-xl border border-border bg-background p-3.5 font-mono text-xs">
            <code>{content}</code>
          </pre>
        )}
      </div>
    );
  }

  if (artifact.artifactType === 'markdown') {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Markdown</span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() =>
              setViewMode((prev) => (prev === 'preview' ? 'source' : 'preview'))
            }
            className="text-[11px]"
          >
            {viewMode === 'preview' ? 'Raw MD' : 'Rendered'}
          </Button>
        </div>
        {viewMode === 'preview' ? (
          <MarkdownRenderer content={content} />
        ) : (
          <pre className="overflow-x-auto rounded-xl border border-border bg-background p-3.5 font-mono text-xs">
            <code>{content}</code>
          </pre>
        )}
      </div>
    );
  }

  // Code artifact with line numbers
  const codeLines = content.split('\n');
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-background p-3 font-mono text-xs leading-relaxed">
      {codeLines.map((line, idx) => (
        <div key={idx} className="flex gap-3">
          <span className="w-6 shrink-0 select-none text-right text-muted-foreground/50">
            {idx + 1}
          </span>
          <span className="whitespace-pre text-foreground">{line || ' '}</span>
        </div>
      ))}
    </div>
  );
}

export const CanvasPreview = memo(CanvasPreviewImpl);
