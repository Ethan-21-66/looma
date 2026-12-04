'use client';

import { memo, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Clock,
  Columns2,
  Compass,
  FileCode2,
  Folder,
  ImageIcon,
  Keyboard,
  Layers,
  MessageSquare,
  MessageSquareText,
  Moon,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Video,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { getModelsByMode } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

interface PaletteAction {
  id: string;
  group:
    | 'Recent'
    | 'Actions'
    | 'Settings'
    | 'Workspaces'
    | 'Models'
    | 'Threads'
    | 'Messages'
    | 'Artifacts'
    | 'Media';
  title: string;
  subtitle?: string;
  badge?: string;
  shortcut?: string;
  icon: typeof Sparkles;
  run: () => void;
}

function fuzzyScore(query: string, haystack: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const target = haystack.toLowerCase();
  const exactIdx = target.indexOf(q);
  if (exactIdx !== -1) {
    return 100 - Math.min(exactIdx, 50);
  }
  let qi = 0;
  let gapPenalty = 0;
  let lastMatch = -1;
  for (let i = 0; i < target.length && qi < q.length; i += 1) {
    if (target[i] === q[qi]) {
      if (lastMatch !== -1 && i - lastMatch > 1) {
        gapPenalty += 1;
      }
      lastMatch = i;
      qi += 1;
    }
  }
  if (qi < q.length) return 0;
  return Math.max(10, 60 - gapPenalty);
}

function CommandPaletteImpl() {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const {
    isCommandPaletteOpen,
    setCommandPaletteOpen,
    setShortcutsModalOpen,
    threads,
    messagesByThread,
    artifactsById,
    studioItems,
    workspaces,
    customModels,
    liveFetchedModels,
    recentPaletteIds,
    recordPaletteCommand,
    setActiveThreadId,
    setActiveWorkspaceId,
    setActiveArtifactId,
    setCanvasOpen,
    switchModelWithHandoff,
    setMode,
    toggleCanvas,
    startFeatureTour,
    resetSessionUsage,
  } = useWorkspaceStore(
    useShallow((s) => ({
      isCommandPaletteOpen: s.isCommandPaletteOpen,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      setShortcutsModalOpen: s.setShortcutsModalOpen,
      threads: s.threads,
      messagesByThread: s.messagesByThread,
      artifactsById: s.artifactsById,
      studioItems: s.studioItems,
      workspaces: s.workspaces,
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      recentPaletteIds: s.recentPaletteIds,
      recordPaletteCommand: s.recordPaletteCommand,
      setActiveThreadId: s.setActiveThreadId,
      setActiveWorkspaceId: s.setActiveWorkspaceId,
      setActiveArtifactId: s.setActiveArtifactId,
      setCanvasOpen: s.setCanvasOpen,
      switchModelWithHandoff: s.switchModelWithHandoff,
      setMode: s.setMode,
      toggleCanvas: s.toggleCanvas,
      startFeatureTour: s.startFeatureTour,
      resetSessionUsage: s.resetSessionUsage,
    }))
  );

  const items = useMemo<PaletteAction[]>(() => {
    const closeAnd = (id: string, fn: () => void) => () => {
      recordPaletteCommand(id);
      setCommandPaletteOpen(false);
      setQuery('');
      setActiveIndex(0);
      fn();
    };

    const actions: PaletteAction[] = [
      {
        id: 'act-new-thread',
        group: 'Actions',
        title: 'New Thread',
        subtitle: 'Start a fresh conversation',
        badge: 'Chat',
        shortcut: '⌘N',
        icon: Plus,
        run: closeAnd('act-new-thread', () => {
          setActiveThreadId(null);
          setMode('chat');
          router.push('/');
        }),
      },
      {
        id: 'act-compare',
        group: 'Actions',
        title: 'Switch to Split Compare Mode',
        subtitle: 'Benchmark up to 4 models side by side',
        badge: 'Arena',
        icon: Columns2,
        run: closeAnd('act-compare', () => {
          setMode('compare');
          router.push('/');
        }),
      },
      {
        id: 'act-canvas',
        group: 'Actions',
        title: 'Toggle Living Canvas Drawer',
        subtitle: 'Inspect or refine HTML, Markdown, Code & Diagrams',
        icon: Layers,
        run: closeAnd('act-canvas', () => toggleCanvas()),
      },
      {
        id: 'act-studio',
        group: 'Actions',
        title: 'Open Kling Media Studio',
        subtitle: 'Generate images & videos asynchronously',
        icon: Video,
        run: closeAnd('act-studio', () => {
          setMode('studio');
          router.push('/studio');
        }),
      },
      {
        id: 'act-shortcuts',
        group: 'Actions',
        title: 'Keyboard Shortcuts',
        subtitle: 'View all keyboard shortcuts',
        shortcut: '?',
        icon: Keyboard,
        run: closeAnd('act-shortcuts', () => setShortcutsModalOpen(true)),
      },
      {
        id: 'act-tour',
        group: 'Actions',
        title: 'Replay Interactive Feature Tour',
        subtitle: '5-step spotlight walkthrough of Looma',
        icon: Compass,
        run: closeAnd('act-tour', () => {
          router.push('/');
          startFeatureTour(0);
        }),
      },
      {
        id: 'act-theme',
        group: 'Actions',
        title:
          resolvedTheme === 'dark'
            ? 'Switch to Light Theme'
            : 'Switch to Dark Theme',
        icon: resolvedTheme === 'dark' ? Sun : Moon,
        run: closeAnd('act-theme', () =>
          setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
        ),
      },
      {
        id: 'act-reset-usage',
        group: 'Actions',
        title: 'Reset Session Usage Counters',
        icon: Sparkles,
        run: closeAnd('act-reset-usage', () => resetSessionUsage()),
      },
    ];

    const settingsActions: PaletteAction[] = [
      {
        id: 'set-general',
        group: 'Settings',
        title: 'Settings · General & Prompt Presets',
        subtitle: 'System health, presets, and orchestrator',
        icon: Settings,
        run: closeAnd('set-general', () => router.push('/settings?tab=general')),
      },
      {
        id: 'set-keys',
        group: 'Settings',
        title: 'Settings · BYOK API Keys Vault',
        subtitle: 'AES-256-GCM encrypted provider keys',
        icon: Settings,
        run: closeAnd('set-keys', () => router.push('/settings?tab=keys')),
      },
      {
        id: 'set-usage',
        group: 'Settings',
        title: 'Settings · Usage & Spend Dashboard',
        subtitle: 'Daily/monthly spend, Auto-Route savings & budget cap',
        icon: Settings,
        run: closeAnd('set-usage', () => router.push('/settings?tab=usage')),
      },
      {
        id: 'set-privacy',
        group: 'Settings',
        title: 'Settings · Privacy & Data Controls',
        subtitle: 'Privacy Mode, export all data, delete all data',
        icon: Settings,
        run: closeAnd('set-privacy', () => router.push('/settings?tab=privacy')),
      },
    ];

    const workspaceActions: PaletteAction[] = workspaces.map((ws) => ({
      id: `ws-${ws.id}`,
      group: 'Workspaces',
      title: `Switch to ${ws.name}`,
      subtitle: ws.systemPrompt ?? 'Workspace filter',
      badge: 'Workspace',
      icon: Folder,
      run: closeAnd(`ws-${ws.id}`, () => {
        setActiveWorkspaceId(ws.id);
      }),
    }));

    const chatModels = getModelsByMode('chat', customModels, liveFetchedModels);
    const modelActions: PaletteAction[] = chatModels.map((model) => ({
      id: `model-${model.id}`,
      group: 'Models',
      title: model.name,
      subtitle: `${model.id} · ${model.description}`,
      badge: model.badge ?? model.provider,
      icon: Sparkles,
      run: closeAnd(`model-${model.id}`, () => {
        void switchModelWithHandoff(model.id);
      }),
    }));

    const threadActions: PaletteAction[] = threads.map((thread) => ({
      id: `thread-${thread.id}`,
      group: 'Threads',
      title: thread.title,
      subtitle: `Model: ${thread.activeModel}`,
      badge: thread.mode,
      icon: MessageSquare,
      run: closeAnd(`thread-${thread.id}`, () => {
        setActiveThreadId(thread.id);
        router.push(`/c/${thread.id}`);
      }),
    }));

    const messageActions: PaletteAction[] = [];
    for (const thread of threads) {
      const msgs = messagesByThread[thread.id] ?? [];
      for (const msg of msgs.slice(-20)) {
        const cleanSnippet = msg.content.replace(/\s+/g, ' ').trim();
        if (!cleanSnippet) continue;
        messageActions.push({
          id: `msg-${msg.id}`,
          group: 'Messages',
          title: cleanSnippet.slice(0, 88),
          subtitle: `In thread: ${thread.title}`,
          badge: msg.role === 'user' ? 'Prompt' : msg.modelId ?? 'Reply',
          icon: MessageSquareText,
          run: closeAnd(`thread-${thread.id}`, () => {
            setActiveThreadId(thread.id);
            router.push(`/c/${thread.id}`);
          }),
        });
      }
    }

    const artifactActions: PaletteAction[] = Object.values(artifactsById).map(
      (art) => ({
        id: `art-${art.id}`,
        group: 'Artifacts',
        title: art.title,
        subtitle: `${art.artifactType} · v${art.currentVersion}`,
        badge: 'Canvas',
        icon: FileCode2,
        run: closeAnd(`art-${art.id}`, () => {
          setActiveArtifactId(art.id);
          setCanvasOpen(true);
        }),
      })
    );

    const mediaActions: PaletteAction[] = studioItems.map((item) => ({
      id: `media-${item.taskId}`,
      group: 'Media',
      title: item.prompt.slice(0, 72) || 'Studio Render',
      subtitle: `${item.mediaType.toUpperCase()} · ${item.aspectRatio} · ${item.status}`,
      badge: 'Studio',
      icon: ImageIcon,
      run: closeAnd(`media-${item.taskId}`, () => {
        setMode('studio');
        router.push('/studio');
      }),
    }));

    return [
      ...actions,
      ...settingsActions,
      ...workspaceActions,
      ...threadActions,
      ...artifactActions,
      ...mediaActions,
      ...modelActions,
      ...messageActions,
    ];
  }, [
    artifactsById,
    customModels,
    liveFetchedModels,
    messagesByThread,
    recordPaletteCommand,
    resetSessionUsage,
    resolvedTheme,
    router,
    setActiveArtifactId,
    setActiveThreadId,
    setActiveWorkspaceId,
    setCanvasOpen,
    setCommandPaletteOpen,
    setMode,
    setShortcutsModalOpen,
    setTheme,
    startFeatureTour,
    studioItems,
    switchModelWithHandoff,
    threads,
    toggleCanvas,
    workspaces,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) {
      const byId = new Map(items.map((item) => [item.id, item]));
      const recentList = (recentPaletteIds ?? [])
        .map((id) => byId.get(id))
        .filter((x): x is PaletteAction => Boolean(x))
        .map((x) => ({ ...x, group: 'Recent' as const, icon: Clock }));
      const base = items.filter((item) => item.group !== 'Messages');
      return [...recentList, ...base].slice(0, 24);
    }

    return items
      .map((item) => {
        const hay = `${item.title} ${item.subtitle ?? ''} ${item.group} ${item.badge ?? ''}`;
        return { item, score: fuzzyScore(q, hay) };
      })
      .filter((scored) => scored.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 30)
      .map((scored) => scored.item);
  }, [items, query, recentPaletteIds]);

  const boundedActiveIndex =
    filtered.length === 0 ? 0 : Math.min(activeIndex, filtered.length - 1);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && filtered.length > 0) {
      e.preventDefault();
      const next = (boundedActiveIndex + 1) % filtered.length;
      setActiveIndex(next);
      itemRefs.current[next]?.scrollIntoView?.({ block: 'nearest' });
    } else if (e.key === 'ArrowUp' && filtered.length > 0) {
      e.preventDefault();
      const next =
        (boundedActiveIndex - 1 + filtered.length) % filtered.length;
      setActiveIndex(next);
      itemRefs.current[next]?.scrollIntoView?.({ block: 'nearest' });
    } else if (e.key === 'Enter' && filtered[boundedActiveIndex]) {
      e.preventDefault();
      filtered[boundedActiveIndex].run();
    }
  };

  return (
    <Dialog open={isCommandPaletteOpen} onOpenChange={setCommandPaletteOpen}>
      <DialogContent
        className="overflow-hidden p-0 sm:max-w-xl"
        showCloseButton={false}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Looma Command Palette</DialogTitle>
          <DialogDescription>
            Quickly search threads, messages, artifacts, media, settings, and models.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
          <Search className="size-4 shrink-0 text-[var(--text-muted)]" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search threads, messages, artifacts, media, settings, or models..."
            className="h-8 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
          />
          <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <ScrollArea className="max-h-[380px] p-2">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No matching threads, messages, artifacts, or commands.
            </p>
          ) : (
            <div className="space-y-1" role="listbox" aria-label="Search results">
              {filtered.map((item, idx) => {
                const Icon = item.icon;
                const selected = idx === boundedActiveIndex;
                return (
                  <button
                    key={`${item.group}-${item.id}`}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={item.run}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                      selected
                        ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] ring-1 ring-[var(--border-strong)]'
                        : 'hover:bg-[var(--bg-subtle)]/70'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Icon className="size-4 shrink-0 text-[var(--accent-primary)]" />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">
                          {item.title}
                        </div>
                        {item.subtitle && (
                          <div className="truncate text-[11px] text-muted-foreground">
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.shortcut && (
                        <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                          {item.shortcut}
                        </kbd>
                      )}
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {item.badge ?? item.group}
                      </Badge>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </ScrollArea>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 px-3.5 py-2 font-mono text-[10px] text-[var(--text-muted)]">
          <span>↑↓ Navigate · ↵ Select · ESC Close</span>
          <span>⌘K Search · ? Shortcuts · ⌘N New Thread</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export const CommandPalette = memo(CommandPaletteImpl);
