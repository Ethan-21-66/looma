'use client';

import { Code2, FileText, GitBranch, Layers, Sparkles, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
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

function CanvasBody({ onClose }: { onClose: () => void }) {
  const {
    artifactsById,
    activeArtifactId,
    setActiveArtifactId,
    openOrCreateArtifact,
  } = useWorkspaceStore();

  const artifacts = Object.values(artifactsById);
  const activeArtifact = activeArtifactId
    ? artifactsById[activeArtifactId]
    : artifacts[artifacts.length - 1];

  return (
    <div className="flex h-full flex-col bg-[var(--bg-surface)]/95 text-[var(--text-primary)] backdrop-blur-md">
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
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close Living Canvas"
            title="Close drawer"
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* Artifact Switcher Tabs (if multiple artifacts exist) */}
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

      {/* Content */}
      <ScrollArea className="flex-1 p-4">
        {activeArtifact ? (
          <div className="space-y-4">
            <LocalErrorBoundary
              title="Artifact Preview Fallback"
              description="This HTML, code, or Mermaid preview encountered a rendering issue."
            >
              <CanvasPreview artifact={activeArtifact} />
            </LocalErrorBoundary>
            <VersionSlider artifact={activeArtifact} />
            <LocalErrorBoundary title="Canvas Editor Fallback">
              <CanvasEditor artifact={activeArtifact} />
            </LocalErrorBoundary>
          </div>
        ) : (
          <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background/40 p-6 text-center">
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
                <span>1-Click Google Docs Export</span>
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
      </ScrollArea>
    </div>
  );
}

export function LivingCanvas() {
  const { isCanvasOpen, setCanvasOpen } = useWorkspaceStore();
  const isMobile = useMediaQuery('(max-width: 767px)');

  return (
    <>
      {/* Desktop Slide-Over Pane */}
      {isCanvasOpen && !isMobile && (
        <aside
          aria-label="Living Canvas drawer"
          className="hidden h-full w-[400px] shrink-0 border-l border-border xl:w-[460px] md:block"
        >
          <CanvasBody onClose={() => setCanvasOpen(false)} />
        </aside>
      )}

      {/* Mobile Overlay Sheet */}
      {isMobile && (
        <Sheet open={isCanvasOpen} onOpenChange={setCanvasOpen}>
          <SheetContent
            side="right"
            className="w-full max-w-md p-0"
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
