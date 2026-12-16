'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Code2,
  Eye,
  FileCode2,
  FilePlus2,
  FileText,
  GitBranch,
  History,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { extractArtifactFromContent } from '@/lib/ai/artifacts';
import { toUserFriendlyError } from '@/lib/ai/error-classify';
import { cn } from '@/lib/utils';
import type { ChatSSEEvent } from '@/types/ai';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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

const INTERACTIVE_DASHBOARD_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif;
    background: #0A0B0D;
    color: #F3F2EE;
    padding: 20px;
    line-height: 1.5;
  }
  .card {
    background: #111318;
    border: 1px solid rgba(243,242,238,0.1);
    border-radius: 14px;
    padding: 18px;
    margin-bottom: 14px;
  }
  .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  .badge {
    font-family: ui-monospace, monospace;
    font-size: 11px;
    background: rgba(255,86,48,0.14);
    color: #FF5630;
    border: 1px solid rgba(255,86,48,0.35);
    padding: 3px 8px;
    border-radius: 999px;
  }
  h2 { font-size: 16px; font-weight: 600; letter-spacing: -0.02em; }
  .subtitle { font-size: 12px; color: #9E9D97; margin-top: 2px; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 16px; }
  .kpi {
    background: #171A21;
    border: 1px solid rgba(243,242,238,0.08);
    border-radius: 10px;
    padding: 12px;
  }
  .kpi-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #9E9D97; font-family: ui-monospace, monospace; }
  .kpi-val { font-size: 18px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .kpi-val.accent { color: #FF5630; }
  .kpi-val.green { color: #22C55E; }
  .control { margin-bottom: 12px; }
  .control-head { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 6px; color: #C6C4BC; }
  input[type=range] { width: 100%; accent-color: #FF5630; cursor: pointer; }
  .bars { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
  .bar-row { display: flex; align-items: center; gap: 10px; font-size: 11px; }
  .bar-name { width: 110px; color: #C6C4BC; white-space: nowrap; }
  .bar-track { flex: 1; height: 8px; background: #1D2028; border-radius: 999px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 999px; transition: width 260ms cubic-bezier(0.22,1,0.36,1); }
  .bar-val { width: 64px; text-align: right; font-family: ui-monospace, monospace; color: #F3F2EE; }
  .btn {
    width: 100%;
    padding: 9px 14px;
    border: none;
    border-radius: 8px;
    background: #FF5630;
    color: #0A0B0D;
    font-weight: 600;
    font-size: 12px;
    cursor: pointer;
    transition: opacity 150ms ease;
  }
  .btn:hover { opacity: 0.9; }
</style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div>
        <h2>Looma Auto-Route Cost Simulator</h2>
        <div class="subtitle">Live interactive sandbox · drag sliders to compute savings</div>
      </div>
      <span class="badge">LIVE SANDBOX</span>
    </div>

    <div class="grid">
      <div class="kpi">
        <div class="kpi-label">Monthly Cost</div>
        <div class="kpi-val accent" id="monthlyCost">$0.00</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Auto-Route Saved</div>
        <div class="kpi-val green" id="savedCost">64%</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Avg Latency</div>
        <div class="kpi-val" id="avgLatency">340ms</div>
      </div>
    </div>

    <div class="control">
      <div class="control-head">
        <span>Daily Prompts</span>
        <strong id="promptsVal">250 / day</strong>
      </div>
      <input id="promptsSlider" type="range" min="20" max="2000" step="10" value="250" />
    </div>

    <div class="control">
      <div class="control-head">
        <span>Avg Tokens / Request</span>
        <strong id="tokensVal">1,800 tok</strong>
      </div>
      <input id="tokensSlider" type="range" min="200" max="8000" step="100" value="1800" />
    </div>

    <div class="bars">
      <div class="bar-row">
        <span class="bar-name">Looma Smart Route</span>
        <div class="bar-track"><div class="bar-fill" id="barLooma" style="width:36%;background:#22C55E;"></div></div>
        <span class="bar-val" id="valLooma">$4.20</span>
      </div>
      <div class="bar-row">
        <span class="bar-name">Flagship Only</span>
        <div class="bar-track"><div class="bar-fill" id="barFlagship" style="width:100%;background:#FF5630;"></div></div>
        <span class="bar-val" id="valFlagship">$11.80</span>
      </div>
    </div>
  </div>

  <button class="btn" id="logBtn">Log Simulation Snapshot to Canvas Console</button>

  <script>
    const promptsEl = document.getElementById('promptsSlider');
    const tokensEl = document.getElementById('tokensSlider');
    function update() {
      const p = Number(promptsEl.value);
      const t = Number(tokensEl.value);
      document.getElementById('promptsVal').textContent = p.toLocaleString() + ' / day';
      document.getElementById('tokensVal').textContent = t.toLocaleString() + ' tok';
      const monthlyM = (p * t * 30) / 1_000_000;
      const flagship = monthlyM * 4.5;
      const smart = monthlyM * 1.45;
      const savedPct = Math.round(((flagship - smart) / Math.max(0.01, flagship)) * 100);
      const latency = Math.round(240 + (t / 8000) * 320);
      document.getElementById('monthlyCost').textContent = '$' + smart.toFixed(2);
      document.getElementById('savedCost').textContent = savedPct + '%';
      document.getElementById('avgLatency').textContent = latency + 'ms';
      document.getElementById('valLooma').textContent = '$' + smart.toFixed(2);
      document.getElementById('valFlagship').textContent = '$' + flagship.toFixed(2);
      document.getElementById('barLooma').style.width = Math.max(12, Math.round((smart / Math.max(0.01, flagship)) * 100)) + '%';
    }
    promptsEl.addEventListener('input', update);
    tokensEl.addEventListener('input', update);
    document.getElementById('logBtn').addEventListener('click', () => {
      console.log('Snapshot:', {
        dailyPrompts: Number(promptsEl.value),
        avgTokens: Number(tokensEl.value),
        monthlyCost: document.getElementById('monthlyCost').textContent,
      });
    });
    update();
  </script>
</body>
</html>`;

const MERMAID_DEMO_TEMPLATE = `flowchart LR
  User["User Prompt"] --> Router["Looma Smart Router"]
  Router -->|Simple / Fast| Flash["Gemini 3.5 Flash"]
  Router -->|Deep Reasoning| Hydrogen["Gemini 4 Hydrogen"]
  Router -->|Multi-Model Eval| Arena["Split Compare Arena"]
  Flash --> Canvas["Living Canvas Sandbox"]
  Hydrogen --> Canvas
  Arena --> Canvas
  Canvas --> Export["Export · Share · Versioning"]`;

const MARKDOWN_DEMO_TEMPLATE = `# Looma Architecture Brief

## Core Capabilities
- **Multi-Model Smart Auto-Routing**: Dynamically selects optimal model per prompt.
- **Split Compare Arena**: Side-by-side live streaming + AI Judge synthesis.
- **Living Canvas**: CSP-sandboxed HTML/React/Mermaid/Markdown workspace with version checkpoints.

---

## Performance Benchmarks

| Pipeline | Target Latency | Isolation |
| --- | --- | --- |
| **Chat Stream** | \`< 250ms TTFT\` | Server SSE + RLS |
| **Living Canvas** | \`Instant\` | \`sandbox="allow-scripts"\` |
| **Split Compare** | \`Parallel SSE\` | BYOK Encrypted Vault |`;

type CanvasStageTab = 'preview' | 'edit' | 'history';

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

  const [stageTab, setStageTab] = useState<CanvasStageTab>('preview');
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

  const launchTemplate = (kind: 'dashboard' | 'mermaid' | 'markdown') => {
    if (kind === 'dashboard') {
      openOrCreateArtifact({
        title: 'AI Cost Simulator Dashboard',
        artifactType: 'html',
        language: 'html',
        content: INTERACTIVE_DASHBOARD_TEMPLATE,
        promptNote: 'Interactive HTML/JS dashboard',
      });
    } else if (kind === 'mermaid') {
      openOrCreateArtifact({
        title: 'System Architecture Diagram',
        artifactType: 'diagram',
        language: 'mermaid',
        content: MERMAID_DEMO_TEMPLATE,
        promptNote: 'Mermaid system diagram',
      });
    } else {
      openOrCreateArtifact({
        title: 'Looma Architecture Brief',
        artifactType: 'markdown',
        language: 'markdown',
        content: MARKDOWN_DEMO_TEMPLATE,
        promptNote: 'Structured Markdown spec',
      });
    }
    setStageTab('preview');
  };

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
      const friendly = toUserFriendlyError(err);
      toast.error(friendly.title, { description: friendly.description });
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
          <Badge variant="secondary" className="shrink-0 font-mono text-[10px] tabular-nums">
            {activeArtifact
              ? `${activeArtifact.artifactType} · v${activeArtifact.selectedVersion}`
              : 'Ready'}
          </Badge>
        </div>

        <div className="flex items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="New canvas template"
                  title="New canvas artifact"
                >
                  <Plus className="size-4" />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="text-[11px]">
                Create Canvas Artifact
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => launchTemplate('dashboard')}
                className="gap-2 text-xs"
              >
                <Code2 className="size-3.5 text-[var(--accent-primary)]" />
                Interactive Dashboard (HTML)
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => launchTemplate('mermaid')}
                className="gap-2 text-xs"
              >
                <GitBranch className="size-3.5 text-[var(--accent-primary)]" />
                Architecture Diagram (Mermaid)
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => launchTemplate('markdown')}
                className="gap-2 text-xs"
              >
                <FileText className="size-3.5 text-[var(--accent-primary)]" />
                Structured Spec (Markdown)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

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
        <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-border bg-muted/30 px-3 py-1.5">
          {artifacts.map((art) => (
            <button
              key={art.id}
              type="button"
              onClick={() => setActiveArtifactId(art.id)}
              className={cn(
                'shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                art.id === activeArtifact?.id
                  ? 'bg-background text-foreground shadow-xs ring-1 ring-[var(--border-hairline)]'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {art.title}
            </button>
          ))}
        </div>
      )}

      {/* Clean Stage Mode Switcher (Preview | Edit & AI | History) — prevents overlapping panes */}
      {activeArtifact && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3 py-1.5">
          <div className="flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setStageTab('preview')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                stageTab === 'preview'
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              <Eye className="size-3 text-[var(--accent-primary)]" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              onClick={() => setStageTab('edit')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                stageTab === 'edit'
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              <Wand2 className="size-3 text-[var(--accent-primary)]" />
              <span>Code &amp; AI Edit</span>
            </button>
            <button
              type="button"
              onClick={() => setStageTab('history')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                stageTab === 'history'
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              <History className="size-3 text-[var(--accent-primary)]" />
              <span>History ({activeArtifact.versions.length})</span>
            </button>
          </div>

          {/* Multi-file quick bar */}
          <div className="flex items-center gap-1 overflow-x-auto">
            {files.map((file) => {
              const active =
                (activeArtifact.activeFilePath ?? files[0]?.path) === file.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => selectArtifactFile(activeArtifact.id, file.path)}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] transition-colors',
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
                  className="h-5 w-20 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 font-mono text-[10px]"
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
                className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <FilePlus2 className="size-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Full-Height Isolated Scroll Stage — ZERO overlapping */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {activeArtifact ? (
          <div className="flex min-h-full flex-col gap-4">
            {stageTab === 'preview' && (
              <div className="flex min-h-0 flex-1 flex-col">
                <LocalErrorBoundary
                  title="Artifact Preview Fallback"
                  description="This HTML, code, or Mermaid preview encountered a rendering issue."
                >
                  <CanvasPreview artifact={activeArtifact} />
                </LocalErrorBoundary>
              </div>
            )}

            {stageTab === 'edit' && (
              <LocalErrorBoundary title="Canvas Editor Fallback">
                <CanvasEditor artifact={activeArtifact} />
              </LocalErrorBoundary>
            )}

            {stageTab === 'history' && (
              <VersionSlider artifact={activeArtifact} />
            )}
          </div>
        ) : (
          <div className="flex min-h-[380px] flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background/40 p-6 text-center">
            <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Sparkles className="size-5" />
            </div>
            <h3 className="text-sm font-semibold">
              Side-by-side Living Canvas
            </h3>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-muted-foreground">
              Interactive HTML/JS apps, Mermaid architecture diagrams, Markdown
              specs, and versioned code artifacts render live here.
            </p>

            <Separator className="my-4 w-32" />

            <div className="grid w-full max-w-xs grid-cols-1 gap-2 text-left">
              <button
                type="button"
                onClick={() => launchTemplate('dashboard')}
                className="flex items-center gap-2.5 rounded-lg border border-border bg-card p-2.5 text-left transition-colors hover:border-[var(--accent-primary)]/50 hover:bg-muted/40"
              >
                <Code2 className="size-4 shrink-0 text-[var(--accent-primary)]" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Interactive Cost Simulator</div>
                  <div className="text-[11px] text-muted-foreground">Live HTML/JS sliders &amp; console</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => launchTemplate('mermaid')}
                className="flex items-center gap-2.5 rounded-lg border border-border bg-card p-2.5 text-left transition-colors hover:border-[var(--accent-primary)]/50 hover:bg-muted/40"
              >
                <GitBranch className="size-4 shrink-0 text-[var(--accent-primary)]" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Architecture Flowchart</div>
                  <div className="text-[11px] text-muted-foreground">Live rendered Mermaid diagram</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => launchTemplate('markdown')}
                className="flex items-center gap-2.5 rounded-lg border border-border bg-card p-2.5 text-left transition-colors hover:border-[var(--accent-primary)]/50 hover:bg-muted/40"
              >
                <FileText className="size-4 shrink-0 text-[var(--accent-primary)]" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Architecture Brief</div>
                  <div className="text-[11px] text-muted-foreground">Formatted Markdown with tables</div>
                </div>
              </button>
            </div>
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
  const [widthPx, setWidthPx] = useState(480);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const draggingRef = useRef(false);
  const effectiveWidthPx = isCompactDesktop ? Math.min(widthPx, 360) : widthPx;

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
      const maxWidth = isCompactDesktop ? 440 : 880;

      const onMove = (moveEvent: PointerEvent) => {
        if (!draggingRef.current) return;
        const delta = startX - moveEvent.clientX;
        const clamped = Math.min(maxWidth, Math.max(300, startWidth + delta));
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
            'relative z-30 hidden h-full shrink-0 border-l border-border animate-in fade-in slide-in-from-right-4 duration-200 lg:block',
            isFullscreen && 'fixed inset-0 z-30 w-screen border-l-0'
          )}
        >
          {!isFullscreen && (
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Resize canvas drawer"
              aria-valuemin={300}
              aria-valuemax={isCompactDesktop ? 440 : 880}
              aria-valuenow={effectiveWidthPx}
              onPointerDown={handleResizePointerDown}
              onKeyDown={(e) => {
                const maxWidth = isCompactDesktop ? 440 : 880;
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  setWidthPx((w) => Math.min(maxWidth, w + 24));
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  setWidthPx((w) => Math.max(300, w - 24));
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
