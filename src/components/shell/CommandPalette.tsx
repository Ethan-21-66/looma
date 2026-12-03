'use client';

import { memo, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Columns2,
  Compass,
  Folder,
  Layers,
  MessageSquare,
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
  group: 'Actions' | 'Workspaces' | 'Models' | 'Threads';
  title: string;
  subtitle?: string;
  badge?: string;
  icon: typeof Sparkles;
  run: () => void;
}

function CommandPaletteImpl() {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [query, setQuery] = useState('');

  const {
    isCommandPaletteOpen,
    setCommandPaletteOpen,
    threads,
    workspaces,
    customModels,
    setActiveThreadId,
    setActiveWorkspaceId,
    switchModelWithHandoff,
    setMode,
    toggleCanvas,
    startFeatureTour,
    resetSessionUsage,
  } = useWorkspaceStore(
    useShallow((s) => ({
      isCommandPaletteOpen: s.isCommandPaletteOpen,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      threads: s.threads,
      workspaces: s.workspaces,
      customModels: s.customModels,
      setActiveThreadId: s.setActiveThreadId,
      setActiveWorkspaceId: s.setActiveWorkspaceId,
      switchModelWithHandoff: s.switchModelWithHandoff,
      setMode: s.setMode,
      toggleCanvas: s.toggleCanvas,
      startFeatureTour: s.startFeatureTour,
      resetSessionUsage: s.resetSessionUsage,
    }))
  );

  const items = useMemo<PaletteAction[]>(() => {
    const closeAnd = (fn: () => void) => () => {
      setCommandPaletteOpen(false);
      setQuery('');
      fn();
    };

    const actions: PaletteAction[] = [
      {
        id: 'act-new-thread',
        group: 'Actions',
        title: 'New Thread',
        subtitle: 'Start a fresh conversation',
        badge: 'Chat',
        icon: Plus,
        run: closeAnd(() => {
          setActiveThreadId(null);
          setMode('chat');
          router.push('/');
        }),
      },
      {
        id: 'act-compare',
        group: 'Actions',
        title: 'Switch to Split Compare Mode',
        subtitle: 'Benchmark 2–3 models side by side',
        badge: 'Arena',
        icon: Columns2,
        run: closeAnd(() => {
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
        run: closeAnd(() => toggleCanvas()),
      },
      {
        id: 'act-studio',
        group: 'Actions',
        title: 'Open Kling Media Studio',
        subtitle: 'Generate images & videos asynchronously',
        icon: Video,
        run: closeAnd(() => {
          setMode('studio');
          router.push('/studio');
        }),
      },
      {
        id: 'act-settings',
        group: 'Actions',
        title: 'Open Settings & BYOK Vault',
        subtitle: 'Configure API keys, custom endpoints & theme accents',
        icon: Settings,
        run: closeAnd(() => router.push('/settings')),
      },
      {
        id: 'act-tour',
        group: 'Actions',
        title: 'Replay Interactive Feature Tour',
        subtitle: '5-step spotlight walkthrough of Looma',
        icon: Compass,
        run: closeAnd(() => {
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
        run: closeAnd(() =>
          setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
        ),
      },
      {
        id: 'act-reset-usage',
        group: 'Actions',
        title: 'Reset Session Usage Counters',
        icon: Sparkles,
        run: closeAnd(() => resetSessionUsage()),
      },
    ];

    const workspaceActions: PaletteAction[] = workspaces.map((ws) => ({
      id: `ws-${ws.id}`,
      group: 'Workspaces',
      title: `Switch to ${ws.name}`,
      subtitle: ws.systemPrompt ?? 'Workspace filter',
      badge: 'Workspace',
      icon: Folder,
      run: closeAnd(() => {
        setActiveWorkspaceId(ws.id);
      }),
    }));

    const chatModels = getModelsByMode('chat', customModels);
    const modelActions: PaletteAction[] = chatModels.map((model) => ({
      id: `model-${model.id}`,
      group: 'Models',
      title: model.name,
      subtitle: model.description,
      badge: model.badge ?? model.provider,
      icon: Sparkles,
      run: closeAnd(() => {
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
      run: closeAnd(() => {
        setActiveThreadId(thread.id);
        router.push(`/c/${thread.id}`);
      }),
    }));

    return [...actions, ...workspaceActions, ...modelActions, ...threadActions];
  }, [
    customModels,
    resolvedTheme,
    resetSessionUsage,
    router,
    setActiveThreadId,
    setActiveWorkspaceId,
    setCommandPaletteOpen,
    setMode,
    setTheme,
    startFeatureTour,
    switchModelWithHandoff,
    threads,
    toggleCanvas,
    workspaces,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 20);
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle?.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [items, query]);

  return (
    <Dialog open={isCommandPaletteOpen} onOpenChange={setCommandPaletteOpen}>
      <DialogContent
        className="overflow-hidden p-0 sm:max-w-lg"
        showCloseButton={false}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Looma Command Palette</DialogTitle>
          <DialogDescription>
            Quickly switch models, threads, workspaces, and workspace tools.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
          <Search className="size-4 shrink-0 text-[var(--text-muted)]" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filtered[0]) {
                e.preventDefault();
                filtered[0].run();
              }
            }}
            placeholder="Search models, threads, workspaces, or actions..."
            className="h-8 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
          />
          <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <ScrollArea className="max-h-[360px] p-2">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No matching commands or threads.
            </p>
          ) : (
            <div className="space-y-1">
              {filtered.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.run}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-muted',
                      idx === 0 && query.trim().length > 0 && 'bg-muted/70'
                    )}
                  >
                    <Icon className="size-4 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-foreground">
                        {item.title}
                      </div>
                      {item.subtitle && (
                        <div className="truncate text-[11px] text-muted-foreground">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      {item.badge ?? item.group}
                    </Badge>
                  </button>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

export const CommandPalette = memo(CommandPaletteImpl);
