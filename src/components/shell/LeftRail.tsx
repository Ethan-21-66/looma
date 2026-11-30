'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Folder,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Sparkles,
  Terminal,
  Video,
} from 'lucide-react';
import { getModelById } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

interface WorkspaceItem {
  id: string;
  name: string;
  color: string;
}

interface ThreadItem {
  id: string;
  workspaceId: string;
  title: string;
  modelLabel: string;
}

const DEFAULT_WORKSPACES: WorkspaceItem[] = [
  { id: 'ws-general', name: 'General', color: '#6366F1' },
  { id: 'ws-engineering', name: 'Engineering', color: '#10B981' },
  { id: 'ws-research', name: 'Research', color: '#F59E0B' },
];

const SAMPLE_THREADS: ThreadItem[] = [
  {
    id: 'thread-architecture',
    workspaceId: 'ws-general',
    title: 'Multi-model routing architecture',
    modelLabel: 'Gemini 2.5 Pro',
  },
  {
    id: 'thread-compare-sql',
    workspaceId: 'ws-engineering',
    title: 'Compare pgvector HNSW tuning',
    modelLabel: 'Split Compare',
  },
  {
    id: 'thread-market-brief',
    workspaceId: 'ws-research',
    title: 'Real-time Tavily briefing',
    modelLabel: 'Claude Sonnet 4',
  },
];

const PROMPT_PRESETS = [
  { command: '/compare', label: 'Side-by-side critique' },
  { command: '/summarize', label: 'Executive brief' },
  { command: '/canvas', label: 'Interactive artifact' },
];

function RailContent({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const {
    activeWorkspaceId,
    activeThreadId,
    threads,
    isLeftRailCollapsed,
    setActiveWorkspaceId,
    setActiveThreadId,
    setDraft,
    setMode,
    toggleLeftRail,
  } = useWorkspaceStore();

  const mergedThreads: ThreadItem[] = [
    ...threads.map((t) => ({
      id: t.id,
      workspaceId: t.workspaceId,
      title: t.title,
      modelLabel: getModelById(t.activeModel)?.name ?? t.activeModel,
    })),
    ...SAMPLE_THREADS.filter(
      (sample) => !threads.some((t) => t.id === sample.id)
    ),
  ];

  const handleNewThread = () => {
    setActiveThreadId(null);
    setMode('chat');
    router.push('/');
    onNavigate?.();
  };

  const handlePresetClick = (command: string) => {
    const key = activeThreadId ?? 'new';
    setDraft(key, `${command} `);
    if (pathname !== '/' && !pathname.startsWith('/c/')) {
      router.push('/');
    }
    onNavigate?.();
  };

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Brand Header */}
      <div
        className={cn(
          'flex h-14 items-center border-b border-sidebar-border px-3',
          collapsed ? 'justify-center' : 'justify-between'
        )}
      >
        <Link
          href="/"
          onClick={onNavigate}
          className="flex items-center gap-2.5 font-semibold tracking-tight"
        >
          <Image
            src="/logo.svg"
            alt="Looma"
            width={26}
            height={26}
            className="shrink-0 rounded-md"
          />
          {!collapsed && <span className="text-base">Looma</span>}
        </Link>

        {!collapsed && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleLeftRail}
            aria-label="Collapse sidebar"
            className="hidden text-muted-foreground hover:text-foreground lg:inline-flex"
          >
            <PanelLeftClose className="size-4" />
          </Button>
        )}
      </div>

      {/* New Thread CTA */}
      <div className="p-3">
        {collapsed ? (
          <Button
            variant="default"
            size="icon"
            onClick={handleNewThread}
            aria-label="New thread"
            className="w-full"
          >
            <Plus className="size-4" />
          </Button>
        ) : (
          <Button
            variant="default"
            onClick={handleNewThread}
            className="w-full justify-start gap-2 font-medium shadow-xs"
          >
            <Plus className="size-4" />
            <span>New Thread</span>
          </Button>
        )}
        {collapsed && isLeftRailCollapsed && (
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleLeftRail}
            aria-label="Expand sidebar"
            className="mt-2 hidden w-full text-muted-foreground hover:text-foreground lg:inline-flex"
          >
            <PanelLeftOpen className="size-4" />
          </Button>
        )}
      </div>

      <ScrollArea className="flex-1 px-2">
        {/* Workspaces */}
        <div className="mb-4">
          {!collapsed && (
            <p className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Workspaces
            </p>
          )}
          <div className="space-y-0.5">
            {DEFAULT_WORKSPACES.map((ws) => {
              const isSelected = activeWorkspaceId === ws.id;
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => setActiveWorkspaceId(ws.id)}
                  title={ws.name}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors',
                    collapsed && 'justify-center px-0',
                    isSelected
                      ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  )}
                >
                  <Folder
                    className="size-4 shrink-0"
                    style={{ color: ws.color }}
                  />
                  {!collapsed && <span className="truncate">{ws.name}</span>}
                </button>
              );
            })}
          </div>
        </div>

        {!collapsed && (
          <>
            <Separator className="my-2 opacity-60" />

            {/* Recent Threads */}
            <div className="mb-4">
              <p className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Recent Threads
              </p>
              <div className="space-y-0.5">
                {mergedThreads.map((thread) => {
                  const isActive =
                    activeThreadId === thread.id ||
                    pathname === `/c/${thread.id}`;
                  return (
                    <Link
                      key={thread.id}
                      href={`/c/${thread.id}`}
                      onClick={() => {
                        setActiveThreadId(thread.id);
                        onNavigate?.();
                      }}
                      className={cn(
                        'flex flex-col rounded-lg px-2.5 py-1.5 text-sm transition-colors',
                        isActive
                          ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                          : 'text-foreground/85 hover:bg-muted/60'
                      )}
                    >
                      <span className="flex items-center gap-2 truncate font-medium">
                        <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{thread.title}</span>
                      </span>
                      <span className="pl-5.5 text-[11px] text-muted-foreground">
                        {thread.modelLabel}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>

            <Separator className="my-2 opacity-60" />

            {/* Prompt Presets */}
            <div className="mb-4">
              <p className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Prompt Presets
              </p>
              <div className="space-y-0.5">
                {PROMPT_PRESETS.map((preset) => (
                  <button
                    key={preset.command}
                    type="button"
                    onClick={() => handlePresetClick(preset.command)}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Terminal className="size-3.5 shrink-0 text-primary" />
                      <span className="truncate">{preset.label}</span>
                    </span>
                    <span className="font-mono text-[10px] opacity-75">
                      {preset.command}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </ScrollArea>

      {/* Bottom Navigation */}
      <div className="border-t border-sidebar-border p-2 space-y-1">
        <Link
          href="/studio"
          onClick={() => {
            setMode('studio');
            onNavigate?.();
          }}
          title="Kling AI Studio"
          className={cn(
            'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
            collapsed && 'justify-center px-0',
            pathname === '/studio'
              ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
              : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
          )}
        >
          <Video className="size-4 shrink-0" />
          {!collapsed && <span>Media Studio</span>}
          {!collapsed && (
            <Sparkles className="ml-auto size-3.5 text-primary opacity-80" />
          )}
        </Link>

        <Link
          href="/settings"
          onClick={onNavigate}
          title="Settings & BYOK"
          className={cn(
            'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
            collapsed && 'justify-center px-0',
            pathname === '/settings'
              ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
              : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
          )}
        >
          <Settings className="size-4 shrink-0" />
          {!collapsed && <span>Settings & BYOK</span>}
        </Link>
      </div>
    </div>
  );
}

export function LeftRail() {
  const { isLeftRailCollapsed, isMobileRailOpen, setMobileRailOpen } =
    useWorkspaceStore();
  const isCompactViewport = useMediaQuery('(max-width: 1023px)');

  return (
    <>
      {/* Desktop Collapsible Rail */}
      <aside
        aria-label="Workspace navigation"
        className={cn(
          'hidden h-full shrink-0 border-r border-sidebar-border transition-[width] duration-200 lg:block',
          isLeftRailCollapsed ? 'w-[60px]' : 'w-[260px]'
        )}
      >
        <RailContent collapsed={isLeftRailCollapsed} />
      </aside>

      {/* Mobile Drawer */}
      {isCompactViewport && (
        <Sheet open={isMobileRailOpen} onOpenChange={setMobileRailOpen}>
          <SheetContent side="left" className="w-[280px] p-0" showCloseButton={false}>
            <SheetTitle className="sr-only">Workspace Navigation</SheetTitle>
            <RailContent
              collapsed={false}
              onNavigate={() => setMobileRailOpen(false)}
            />
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}
