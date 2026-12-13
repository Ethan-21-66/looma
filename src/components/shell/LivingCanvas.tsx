'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Code2,
  FileCode2,
  FilePlus2,
  FileText,
  GitBranch,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { extractArtifactFromContent } from '@/lib/ai/artifacts';
import { cn } from '@/lib/utils';
import type { ChatSSEEvent } from '@/types/ai';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { CanvasEditor } from '@/components/canvas/CanvasEditor';
import { CanvasPreview } from '@/components/canvas/CanvasPreview';
import { ExportMenu } from '@/components/canvas/ExportMenu';
import { VersionSlider } from '@/components/canvas/VersionSlider';

const SAMPLE_ARTIFACT = `<!DOCTYPE html>
<html>
  <body style="font-family:system-ui;padding:24px;background:#0A0B0D;color:#F3F2EE;">
    <div style="border:1px solid rgba(243,242,238,0.12);background:#111317;padding:20px;border-radius:12px;">
      <h2 style="margin:0 0 8px;color:#FF5630;">Looma Sandboxed Widget</h2>
      <p style="margin:0;font-size:14px;color:#9E9D97;">
        Rendered inside a CSP-isolated iframe with zero host access.
      </p>
    </div>
  </body>
</html>`;

function CanvasBody({
  onClose,
  isFullscreen,
  onToggleFullscreen,
}: {
  onClose: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}) {
  const {
    artifactsById,
    activeArtifactId,
    activeModel,
    demoPreviewMode,
    canvasConsoleLogs,
    setActiveArtifactId,
    openOrCreateArtifact,
    appendArtifactVersion,
    selectArtifactFile,
    setArtifactFiles,
    clearCanvasConsoleLogs,
  } = useWorkspaceStore(
    useShallow((s) => ({
      artifactsById: s.artifactsById,
      activeArtifactId: s.activeArtifactId,
      activeModel: s.activeModel,
      demoPreviewMode: s.demoPreviewMode,
      canvasConsoleLogs: s.canvasConsoleLogs,
      setActiveArtifactId: s.setActiveArtifactId,
      openOrCreateArtifact: s.openOrCreateArtifact,
      appendArtifactVersion: s.appendArtifactVersion,
      selectArtifactFile: s.selectArtifactFile,
      setArtifactFiles: s.setArtifactFiles,
      clearCanvasConsoleLogs: s.clearCanvasConsoleLogs,
    }))
  );

  const [isConsoleOpen, setIsConsoleOpen] = useState(false);
  const [newFileName, setNewFileName] = useState('');
  const [isAddingFile, setIsAddingFile] = useState(false);
  const [fixingConsoleError, setFixingConsoleError] = useState(false);

  const artifacts = Object.values(artifactsById);
  const activeArtifact = activeArtifactId
    ? artifactsById[activeArtifactId]
    : artifacts[artifacts.length - 1];

  const files = activeArtifact?.files ?? [];
  const errorEntries = (canvasConsoleLogs ?? []).filter(
    (entry) => entry.level === 'error'
  );
  const errorCount = errorEntries.length;

  const handleAskAiFixError = async () => {
    if (!activeArtifact || errorEntries.length === 0 || fixingConsoleError) return;
    setFixingConsoleError(true);
    try {
      const errorSummary = errorEntries
        .slice(-3)
        .map((e) => e.message)
        .join('\n');
      const prompt = [
        `Fix the runtime error(s) in this ${activeArtifact.artifactType} artifact (${activeArtifact.title}).`,
        `Console error(s):\n${errorSummary}`,
        `Current content:\n\`\`\`${activeArtifact.language ?? ''}\n${activeArtifact.content ?? ''}\n\`\`\``,
        'Return the fixed complete artifact inside a fenced code block.',
      ].join('\n\n');

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: activeArtifact.threadId,
          modelId: activeModel,
          messages: [{ role: 'user', content: prompt }],
          demoPreviewMode,
        }),
      });
      if (!res.ok || !res.body) {
        throw new Error(`Fix request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let replyText = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          const line = frame.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          const evt = JSON.parse(line.slice(6)) as ChatSSEEvent;
          if (evt.type === 'delta') replyText += evt.text;
        }
      }

      const extracted = extractArtifactFromContent(replyText);
      const nextContent = extracted?.content || replyText.trim();
      if (nextContent) {
        appendArtifactVersion(activeArtifact.id, {
          content: nextContent,
          promptNote: `Fix error: ${errorEntries[0].message.slice(0, 48)}`,
        });
        clearCanvasConsoleLogs();
        toast.success('Applied AI error fix to Canvas');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to fix error');
    } finally {
      setFixingConsoleError(false);
    }
  };

  const handleAddFile = () => {
    if (!activeArtifact) return;
    const clean = newFileName.trim();
    if (!clean) return;
    const existing = activeArtifact.files ?? [];
    if (existing.some((f) => f.path === clean)) {
      selectArtifactFile(activeArtifact.id, clean);
      setNewFileName('');
      setIsAddingFile(false);
      return;
    }
    const ext = clean.split('.').pop()?.toLowerCase() ?? 'txt';
    const nextFiles = [
      ...existing,
      {
        path: clean,
        language: ext,
        content: `/* ${clean} */\n`,
      },
    ];
    setArtifactFiles(activeArtifact.id, nextFiles, clean);
    setNewFileName('');
    setIsAddingFile(false);
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg-surface)] text-[var(--text-primary)]">
      {/* Drawer Header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Layers className="size-4 shrink-0 text-[var(--accent-primary)]" />
          <span className="truncate text-sm font-semibold">
            {activeArtifact?.title ?? 'Living Canvas'}
          </span>
          <Badge variant="secondary" className="font-mono text-[10px] tabular-nums">
            {activeArtifact
              ? `${activeArtifact.artifactType} · v${activeArtifact.selectedVersion}`
              : 'Ready'}
          </Badge>
        </div>

        <div className="flex items-center gap-1">
          {activeArtifact && <ExportMenu artifact={activeArtifact} />}
          {onToggleFullscreen && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={onToggleFullscreen}
                    aria-pressed={Boolean(isFullscreen)}
                    aria-label={isFullscreen ? 'Exit full screen' : 'Full screen canvas'}
                    title={isFullscreen ? 'Exit full screen' : 'Full screen'}
                  >
                    {isFullscreen ? (
                      <Minimize2 className="size-4" />
                    ) : (
                      <Maximize2 className="size-4" />
                    )}
                  </Button>
                }
              />
              <TooltipContent side="bottom">
                {isFullscreen ? 'Exit full screen' : 'Full screen canvas'}
              </TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onClose}
                  aria-label="Close Living Canvas"
                  title="Close drawer"
                >
                  <X className="size-4" />
                </Button>
              }
            />
            <TooltipContent side="bottom">Close drawer</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Artifact Switcher Tabs */}
      {artifacts.length > 1 && (
        <div className="flex gap-1 overflow-x-auto border-b border-border bg-muted/30 px-3 py-1.5">
          {artifacts.map((art) => (
            <button
              key={art.id}
              type="button"
              onClick={() => setActiveArtifactId(art.id)}
              className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                art.id === activeArtifact?.id
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {art.title}
            </button>
          ))}
        </div>
      )}

      {/* Multi-file Tree Bar */}
      {activeArtifact && (
        <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3 py-1.5">
          {files.map((file) => {
            const active =
              (activeArtifact.activeFilePath ?? files[0]?.path) === file.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => selectArtifactFile(activeArtifact.id, file.path)}
                className={cn(
                  'inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[11px] transition-colors',
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] ring-1 ring-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                <FileCode2 className="size-3 text-[var(--accent-primary)]" />
                <span>{file.path}</span>
              </button>
            );
          })}

          {isAddingFile ? (
            <div className="flex items-center gap-1">
              <input
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddFile();
                  if (e.key === 'Escape') setIsAddingFile(false);
                }}
                placeholder="styles.css"
                aria-label="New file path"
                className="h-5 w-24 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 font-mono text-[10px]"
              />
              <Button
                type="button"
                size="xs"
                onClick={handleAddFile}
                className="h-5 px-1.5 text-[10px]"
              >
                Add
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsAddingFile(true)}
              title="Add file to multi-file artifact"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <FilePlus2 className="size-3" />
              <span>File</span>
            </button>
          )}
        </div>
      )}

      {/* Full-Height Content Stage */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
        {activeArtifact ? (
          <div className="flex min-h-0 flex-1 flex-col gap-4">
            <div className="flex min-h-[380px] flex-1 flex-col">
              <LocalErrorBoundary
                title="Artifact Preview Fallback"
                description="This HTML, code, or Mermaid preview encountered a rendering issue."
              >
                <CanvasPreview artifact={activeArtifact} />
              </LocalErrorBoundary>
            </div>
            <VersionSlider artifact={activeArtifact} />
            <LocalErrorBoundary title="Canvas Editor Fallback">
              <CanvasEditor artifact={activeArtifact} />
            </LocalErrorBoundary>
          </div>
        ) : (
          <div className="flex min-h-[360px] flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background/40 p-6 text-center">
            <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Sparkles className="size-5" />
            </div>
            <h3 className="text-sm font-semibold">
              Side-by-side Artifact Workspace
            </h3>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-muted-foreground">
              HTML/React widgets, Mermaid diagrams, Markdown docs, and versioned
              code artifacts auto-open here when generated.
            </p>

            <Separator className="my-4 w-32" />

            <div className="grid w-full max-w-xs grid-cols-2 gap-2 text-left text-[11px] text-muted-foreground">
              <div className="flex items-center gap-1.5 rounded-lg border border-border bg-card p-2">
                <Code2 className="size-3.5 text-primary" />
                <span>Sandboxed UI</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg border border-border bg-card p-2">
                <GitBranch className="size-3.5 text-primary" />
                <span>Version Slider</span>
              </div>
              <div className="col-span-2 flex items-center gap-1.5 rounded-lg border border-border bg-card p-2">
                <FileText className="size-3.5 text-primary" />
                <span>1-Click Google Docs, ZIP &amp; Share Export</span>
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              className="mt-5"
              onClick={() =>
                openOrCreateArtifact({
                  title: 'Sandboxed HTML Widget',
                  artifactType: 'html',
                  language: 'html',
                  content: SAMPLE_ARTIFACT,
                  promptNote: 'Sample interactive widget',
                })
              }
            >
              Preview Sample Artifact
            </Button>
          </div>
        )}
      </div>

      {/* Console & Error Output Panel */}
      <div className="shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55">
        <div className="flex items-center justify-between px-3 py-1.5">
          <button
            type="button"
            aria-expanded={isConsoleOpen}
            onClick={() => setIsConsoleOpen((v) => !v)}
            className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Terminal className="size-3.5 text-[var(--accent-primary)]" />
            <span>Console ({(canvasConsoleLogs ?? []).length})</span>
            {errorCount > 0 && (
              <span className="rounded bg-destructive/15 px-1 font-mono text-[10px] text-destructive">
                {errorCount} err
              </span>
            )}
            <ChevronDown
              className={cn(
                'size-3 transition-transform',
                !isConsoleOpen && '-rotate-90'
              )}
            />
          </button>

          <div className="flex items-center gap-2">
            {errorCount > 0 && activeArtifact && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={fixingConsoleError}
                onClick={() => void handleAskAiFixError()}
                className="h-6 gap-1 border-destructive/35 bg-destructive/10 text-[10px] text-destructive hover:bg-destructive/15"
              >
                {fixingConsoleError ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Wrench className="size-3" />
                )}
                <span>Ask AI to fix error</span>
              </Button>
            )}
            {(canvasConsoleLogs ?? []).length > 0 && (
              <button
                type="button"
                onClick={clearCanvasConsoleLogs}
                aria-label="Clear console output"
                className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <Trash2 className="size-3" />
                Clear
              </button>
            )}
          </div>
        </div>

        {isConsoleOpen && (
          <div
            role="log"
            aria-live="polite"
            className="max-h-36 overflow-y-auto border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[11px]"
          >
            {(canvasConsoleLogs ?? []).length === 0 ? (
              <div className="text-[var(--text-muted)]">
                No console messages or runtime errors captured from preview.
              </div>
            ) : (
              <div className="space-y-1">
                {canvasConsoleLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className={cn(
                      'break-words',
                      entry.level === 'error' && 'text-destructive',
                      entry.level === 'warn' &&
                        'text-amber-600 dark:text-amber-400',
                      entry.level === 'log' && 'text-[var(--text-secondary)]'
                    )}
                  >
                    <span className="mr-1.5 uppercase opacity-60">
                      [{entry.level}]
                    </span>
                    {entry.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sandboxed CSP Isolation Footer */}
      <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[10px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="size-3 text-[var(--status-live)]" />
          <span>Sandboxed CSP isolation · no host cookies or DOM access</span>
        </span>
        <span className="font-mono">sandbox=&quot;allow-scripts&quot;</span>
      </footer>
    </div>
  );
}

export function LivingCanvas() {
  const { isCanvasOpen, setCanvasOpen } = useWorkspaceStore(
    useShallow((s) => ({
      isCanvasOpen: s.isCanvasOpen,
      setCanvasOpen: s.setCanvasOpen,
    }))
  );
  const isCompactViewport = useMediaQuery('(max-width: 1023px)');
  const isCompactDesktop = useMediaQuery('(max-width: 1280px)');
  const [widthPx, setWidthPx] = useState(460);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const draggingRef = useRef(false);
  const effectiveWidthPx = isCompactDesktop ? Math.min(widthPx, 340) : widthPx;

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      draggingRef.current = true;
      const startX = e.clientX;
      const startWidth = effectiveWidthPx;
      const maxWidth = isCompactDesktop ? 420 : 860;

      const onMove = (moveEvent: PointerEvent) => {
        if (!draggingRef.current) return;
        const delta = startX - moveEvent.clientX;
        const clamped = Math.min(maxWidth, Math.max(280, startWidth + delta));
        setWidthPx(clamped);
      };

      const onUp = () => {
        draggingRef.current = false;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [effectiveWidthPx, isCompactDesktop]
  );

  return (
    <>
      {/* Desktop Slide-Over / Resizable / Full-Screen Pane */}
      {isCanvasOpen && !isCompactViewport && (
        <aside
          aria-label="Living Canvas drawer"
          style={isFullscreen ? undefined : { width: `${effectiveWidthPx}px` }}
          className={cn(
            'relative z-30 hidden h-full shrink-0 border-l border-border lg:block',
            isFullscreen && 'fixed inset-0 z-30 w-screen border-l-0'
          )}
        >
          {!isFullscreen && (
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Resize canvas drawer"
              aria-valuemin={280}
              aria-valuemax={isCompactDesktop ? 420 : 860}
              aria-valuenow={effectiveWidthPx}
              onPointerDown={handleResizePointerDown}
              onKeyDown={(e) => {
                const maxWidth = isCompactDesktop ? 420 : 860;
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  setWidthPx((w) => Math.min(maxWidth, w + 24));
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  setWidthPx((w) => Math.max(280, w - 24));
                }
              }}
              className="absolute top-0 bottom-0 -left-1 z-20 w-2 cursor-col-resize transition-colors hover:bg-[var(--accent-primary)]/35 focus-visible:bg-[var(--accent-primary)]/45"
            />
          )}
          <CanvasBody
            onClose={() => {
              setIsFullscreen(false);
              setCanvasOpen(false);
            }}
            isFullscreen={isFullscreen}
            onToggleFullscreen={() => setIsFullscreen((f) => !f)}
          />
        </aside>
      )}

      {/* Mobile & Tablet (<1024px) Full-Screen Slide-Up Bottom Sheet */}
      {isCompactViewport && (
        <Sheet open={isCanvasOpen} onOpenChange={setCanvasOpen}>
          <SheetContent
            side="bottom"
            className="h-[92dvh] max-h-[92dvh] w-full max-w-none rounded-t-2xl p-0"
            showCloseButton={false}
          >
            <SheetTitle className="sr-only">Living Canvas</SheetTitle>
            <CanvasBody onClose={() => setCanvasOpen(false)} />
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}
