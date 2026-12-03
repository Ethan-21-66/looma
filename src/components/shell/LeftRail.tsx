'use client';

import {
  type ReactElement,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Show, SignInButton, UserButton } from '@clerk/nextjs';
import {
  Briefcase,
  Check,
  ChevronDown,
  Code2,
  Compass,
  Folder,
  FolderInput,
  HelpCircle,
  LogIn,
  MessageSquare,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { getModelById, resolveActiveModelId } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useWorkspaceStore, type WorkspaceThread } from '@/stores/useWorkspaceStore';
import type { CustomModelItem, WorkspaceItem } from '@/types/ai';

const WORKSPACE_ICON_MAP = {
  folder: Folder,
  code: Code2,
  compass: Compass,
  briefcase: Briefcase,
  sparkles: Sparkles,
} as const;

const WORKSPACE_COLORS = [
  '#6366f1',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#8b5cf6',
] as const;

interface PromptPreset {
  id: string;
  command: string;
  title: string;
  mode: 'chat' | 'compare';
  prompt: string;
}

const PROMPT_PRESETS: PromptPreset[] = [
  {
    id: 'compare-architecture',
    command: '/compare',
    title: 'Architecture Trade-offs',
    mode: 'compare',
    prompt:
      '/compare Evaluate architectural trade-offs, latency, cost, and operational complexity for: ',
  },
  {
    id: 'summarize-brief',
    command: '/summarize',
    title: 'Executive Brief',
    mode: 'chat',
    prompt:
      '/summarize Distill this into an executive summary with key decisions, risks, and next steps:\n\n',
  },
  {
    id: 'canvas-spec',
    command: '/canvas',
    title: 'Interactive Prototype',
    mode: 'chat',
    prompt:
      '/canvas Create a clean, responsive interactive HTML/CSS/JS prototype for: ',
  },
];

function WorkspaceIcon({
  icon,
  className,
}: {
  icon: string;
  className?: string;
}) {
  const Icon =
    WORKSPACE_ICON_MAP[icon as keyof typeof WORKSPACE_ICON_MAP] ?? Folder;
  return <Icon className={className} strokeWidth={1.75} />;
}

function formatRelativeTime(isoDate: string, nowMs: number): string {
  const timestamp = Date.parse(isoDate);
  if (!Number.isFinite(timestamp)) return 'now';
  const diffSec = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
  if (diffSec < 60) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d`;
  const diffWeeks = Math.floor(diffDays / 7);
  return `${diffWeeks}w`;
}

function RailTooltip({
  enabled,
  label,
  children,
}: {
  enabled: boolean;
  label: string;
  children: ReactElement;
}) {
  if (!enabled) return children;
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="right" sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

interface ThreadRowProps {
  thread: WorkspaceThread;
  isActive: boolean;
  isRenaming: boolean;
  renameValue: string;
  nowMs: number;
  workspaces: WorkspaceItem[];
  customModels: CustomModelItem[];
  onSelect: () => void;
  onTogglePin: () => void;
  onStartRename: () => void;
  onChangeRename: (val: string) => void;
  onConfirmRename: () => void;
  onCancelRename: () => void;
  onMove: (workspaceId: string) => void;
  onDelete: () => void;
}

function ThreadRow({
  thread,
  isActive,
  isRenaming,
  renameValue,
  nowMs,
  workspaces,
  customModels,
  onSelect,
  onTogglePin,
  onStartRename,
  onChangeRename,
  onConfirmRename,
  onCancelRename,
  onMove,
  onDelete,
}: ThreadRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const modelDef = getModelById(
    resolveActiveModelId(thread.activeModel),
    customModels
  );
  const relativeTime = formatRelativeTime(thread.updatedAt, nowMs);

  if (isRenaming) {
    return (
      <div className="flex items-center gap-1.5 rounded-lg bg-black/[0.04] px-2 py-1 dark:bg-white/[0.06]">
        <Input
          value={renameValue}
          onChange={(e) => onChangeRename(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onConfirmRename();
            if (e.key === 'Escape') onCancelRename();
          }}
          className="h-7 flex-1 text-xs"
          autoFocus
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onConfirmRename}
          aria-label="Confirm rename"
          className="text-emerald-600 dark:text-emerald-400"
        >
          <Check className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onCancelRename}
          aria-label="Cancel rename"
        >
          <X className="size-3.5" />
        </Button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'group relative flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] transition-all',
        isActive
          ? 'bg-indigo-500/10 text-slate-900 ring-1 ring-indigo-500/25 dark:bg-white/[0.07] dark:text-white dark:ring-indigo-400/25'
          : 'text-slate-600 hover:bg-black/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-slate-100'
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
        title={thread.title}
      >
        <span
          className={cn(
            'flex size-5 shrink-0 items-center justify-center rounded-md ring-1',
            isActive
              ? 'bg-indigo-500/15 ring-indigo-500/25 dark:bg-indigo-400/15 dark:ring-indigo-400/30'
              : 'bg-black/[0.04] ring-black/[0.06] dark:bg-white/[0.06] dark:ring-white/[0.08]'
          )}
        >
          {modelDef?.iconPath ? (
            <Image
              src={modelDef.iconPath}
              alt={modelDef.name}
              width={13}
              height={13}
              className="size-3.5 shrink-0 opacity-90"
            />
          ) : (
            <MessageSquare
              className="size-3 text-slate-500 dark:text-slate-400"
              strokeWidth={1.75}
            />
          )}
        </span>
        <span className="truncate font-medium leading-tight">
          {thread.title}
        </span>
      </button>

      {/* Idle Timestamp & Pin status (hidden cleanly on hover/menu open) */}
      <div
        className={cn(
          'shrink-0 items-center gap-1 text-[10px] tabular-nums text-slate-400 dark:text-slate-500',
          menuOpen
            ? 'hidden'
            : 'flex group-focus-within:hidden group-hover:hidden'
        )}
      >
        {thread.isPinned && (
          <Pin
            className="size-2.5 text-indigo-500 dark:text-indigo-400"
            strokeWidth={2}
          />
        )}
        <span>{relativeTime}</span>
      </div>

      {/* Quick Actions revealed on hover/focus/menu open */}
      <div
        className={cn(
          'shrink-0 items-center gap-0.5',
          menuOpen
            ? 'flex'
            : 'hidden group-focus-within:flex group-hover:flex'
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onTogglePin}
          title={thread.isPinned ? 'Unpin thread' : 'Pin thread'}
          aria-label={thread.isPinned ? 'Unpin thread' : 'Pin thread'}
          className="size-6 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        >
          {thread.isPinned ? (
            <PinOff className="size-3" />
          ) : (
            <Pin className="size-3" />
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onStartRename}
          title="Rename thread"
          aria-label="Rename thread"
          className="size-6 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        >
          <Pencil className="size-3" />
        </Button>

        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`More actions for ${thread.title}`}
                className="size-6 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={onStartRename}>
              <Pencil className="size-3.5" />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onTogglePin}>
              {thread.isPinned ? (
                <>
                  <PinOff className="size-3.5" />
                  Unpin thread
                </>
              ) : (
                <>
                  <Pin className="size-3.5" />
                  Pin to top
                </>
              )}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
              Move to workspace
            </DropdownMenuLabel>
            {workspaces
              .filter((ws) => ws.id !== thread.workspaceId)
              .map((ws) => (
                <DropdownMenuItem key={ws.id} onClick={() => onMove(ws.id)}>
                  <FolderInput className="size-3.5" />
                  <span className="truncate">{ws.name}</span>
                </DropdownMenuItem>
              ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onDelete}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="size-3.5" />
              Delete thread
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function RailContent({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    workspaces,
    activeWorkspaceId,
    activeThreadId,
    threads,
    customModels,
    connectedProviders,
    isLeftRailCollapsed,
    setActiveWorkspaceId,
    setActiveThreadId,
    setDraft,
    setMode,
    toggleLeftRail,
    createWorkspace,
    updateWorkspace,
    deleteWorkspace,
    renameThread,
    togglePinThread,
    moveThreadToWorkspace,
    deleteThread,
    startFeatureTour,
  } = useWorkspaceStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [showAllWorkspaces, setShowAllWorkspaces] = useState(false);
  const [presetsExpanded, setPresetsExpanded] = useState(true);
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Workspace modal state
  const [wsModalOpen, setWsModalOpen] = useState(false);
  const [editingWs, setEditingWs] = useState<WorkspaceItem | null>(null);
  const [wsName, setWsName] = useState('');
  const [wsIcon, setWsIcon] = useState('folder');
  const [wsColor, setWsColor] = useState<string>(WORKSPACE_COLORS[0]);
  const [wsSystemPrompt, setWsSystemPrompt] = useState('');

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const activeWorkspace = useMemo(
    () => workspaces.find((ws) => ws.id === activeWorkspaceId) ?? workspaces[0],
    [workspaces, activeWorkspaceId]
  );

  const threadCountsByWorkspace = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const thread of threads) {
      counts[thread.workspaceId] = (counts[thread.workspaceId] ?? 0) + 1;
    }
    return counts;
  }, [threads]);

  const visibleThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads
      .filter((t) =>
        showAllWorkspaces ? true : t.workspaceId === activeWorkspaceId
      )
      .filter((t) => (!q ? true : t.title.toLowerCase().includes(q)))
      .sort((a, b) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
          return a.isPinned ? -1 : 1;
        }
        return (
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
      });
  }, [threads, showAllWorkspaces, activeWorkspaceId, searchQuery]);

  const pinnedThreads = useMemo(
    () => visibleThreads.filter((t) => Boolean(t.isPinned)),
    [visibleThreads]
  );

  const recentThreads = useMemo(
    () => visibleThreads.filter((t) => !t.isPinned),
    [visibleThreads]
  );

  const handleNewThread = useCallback(() => {
    setActiveThreadId(null);
    setMode('chat');
    if (pathname !== '/') {
      router.push('/');
    }
    onNavigate?.();
  }, [setActiveThreadId, setMode, pathname, router, onNavigate]);

  // Register Mod+N shortcut once from desktop rail instance
  useEffect(() => {
    if (onNavigate) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'n'
      ) {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        handleNewThread();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleNewThread, onNavigate]);

  const handlePresetClick = (preset: PromptPreset) => {
    const draftKey = activeThreadId ?? 'new';
    setDraft(draftKey, preset.prompt);
    setMode(preset.mode);
    if (pathname !== '/') {
      router.push('/');
    }
    onNavigate?.();
  };

  const openCreateWsModal = () => {
    setEditingWs(null);
    setWsName('');
    setWsIcon('folder');
    setWsColor(WORKSPACE_COLORS[0]);
    setWsSystemPrompt('');
    setWsModalOpen(true);
  };

  const openEditWsModal = (ws: WorkspaceItem) => {
    setEditingWs(ws);
    setWsName(ws.name);
    setWsIcon(ws.icon);
    setWsColor(ws.color);
    setWsSystemPrompt(ws.systemPrompt ?? '');
    setWsModalOpen(true);
  };

  const handleSaveWorkspace = async () => {
    const trimmed = wsName.trim();
    if (!trimmed) return;
    if (editingWs) {
      await updateWorkspace({
        id: editingWs.id,
        name: trimmed,
        icon: wsIcon,
        color: wsColor,
        systemPrompt: wsSystemPrompt.trim() || null,
      });
    } else {
      await createWorkspace({
        name: trimmed,
        icon: wsIcon,
        color: wsColor,
        systemPrompt: wsSystemPrompt.trim() || null,
      });
    }
    setWsModalOpen(false);
  };

  const hasLiveApi = connectedProviders.length > 0;

  return (
    <div className="flex h-full flex-col bg-white/75 text-sidebar-foreground backdrop-blur-xl dark:bg-[#0B0D13]/80">
      {/* Brand Header */}
      <div
        className={cn(
          'flex h-14 shrink-0 items-center border-b border-black/[0.06] dark:border-white/[0.06]',
          collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
        )}
      >
        {!collapsed ? (
          <>
            <Link
              href="/"
              onClick={onNavigate}
              className="group flex items-center gap-2.5"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-violet-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_2px_8px_rgba(99,102,241,0.3)] transition-transform duration-150 group-hover:scale-[1.03]">
                <Sparkles className="size-4" strokeWidth={2} />
              </div>
              <div className="flex flex-col">
                <span className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  Looma
                </span>
              </div>
            </Link>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={toggleLeftRail}
              title={
                isLeftRailCollapsed ? 'Expand sidebar' : 'Collapse sidebar'
              }
              aria-label="Toggle sidebar"
              className="hidden size-7 rounded-lg text-slate-500 hover:bg-black/[0.05] hover:text-slate-900 lg:inline-flex dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              <PanelLeftClose className="size-4" strokeWidth={1.75} />
            </Button>
          </>
        ) : (
          <RailTooltip enabled={collapsed} label="Expand sidebar">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={toggleLeftRail}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="size-9 rounded-xl text-slate-600 hover:bg-black/[0.05] hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.07] dark:hover:text-white"
            >
              <PanelLeftOpen className="size-4" strokeWidth={1.75} />
            </Button>
          </RailTooltip>
        )}
      </div>

      {/* Primary New Thread CTA */}
      <div className={cn('shrink-0 pt-3 pb-2', collapsed ? 'px-2' : 'px-3.5')}>
        <RailTooltip enabled={collapsed} label="New Thread (⌘N)">
          <button
            type="button"
            onClick={handleNewThread}
            title="New Thread (⌘N)"
            aria-label="New Thread"
            className={cn(
              'flex w-full items-center rounded-xl bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_2px_8px_rgba(79,70,229,0.28)] transition-all duration-150 hover:from-indigo-500/95 hover:to-indigo-600/95 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_4px_12px_rgba(79,70,229,0.34)] active:scale-[0.98]',
              collapsed
                ? 'mx-auto size-10 justify-center p-0'
                : 'h-9 justify-between px-3 text-[13px] font-medium'
            )}
          >
            <span className="flex items-center gap-2">
              <Plus className="size-4 shrink-0" strokeWidth={2.2} />
              {!collapsed && <span>New Thread</span>}
            </span>
            {!collapsed && (
              <kbd className="rounded-md bg-white/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white/95 ring-1 ring-white/20">
                ⌘N
              </kbd>
            )}
          </button>
        </RailTooltip>
      </div>

      {/* Main Scrollable Area */}
      <ScrollArea className="min-h-0 flex-1">
        <div className={cn('space-y-4 py-2', collapsed ? 'px-2' : 'px-3.5')}>
          {/* Section 1: Workspaces */}
          <div>
            {!collapsed && (
              <div className="mb-1.5 flex items-center justify-between px-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Workspaces
                  </span>
                  <span className="rounded-full bg-black/[0.05] px-1.5 py-0.2 text-[10px] font-medium tabular-nums text-slate-500 dark:bg-white/[0.06] dark:text-slate-400">
                    {workspaces.length}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={openCreateWsModal}
                  title="Create workspace"
                  aria-label="Create workspace"
                  className="size-5 rounded-md text-slate-400 hover:bg-black/[0.05] hover:text-slate-900 dark:text-slate-500 dark:hover:bg-white/[0.07] dark:hover:text-white"
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>
            )}

            <div className={cn('space-y-1', collapsed && 'flex flex-col items-center')}>
              {workspaces.map((ws) => {
                const isActive = ws.id === activeWorkspaceId;
                const count = threadCountsByWorkspace[ws.id] ?? 0;

                if (collapsed) {
                  return (
                    <RailTooltip
                      key={ws.id}
                      enabled
                      label={`${ws.name} (${count})`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveWorkspaceId(ws.id);
                          setActiveThreadId(null);
                          if (pathname !== '/') router.push('/');
                        }}
                        title={ws.name}
                        aria-label={ws.name}
                        className={cn(
                          'relative flex size-9 items-center justify-center rounded-xl transition-all',
                          isActive
                            ? 'bg-indigo-500/12 text-slate-900 ring-1 ring-indigo-500/30 dark:bg-white/[0.08] dark:text-white dark:ring-indigo-400/30'
                            : 'text-slate-500 hover:bg-black/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                        )}
                      >
                        <WorkspaceIcon icon={ws.icon} className="size-4" />
                        <span
                          className="absolute right-1.5 bottom-1.5 size-1.5 rounded-full ring-1 ring-white dark:ring-[#0B0D13]"
                          style={{ backgroundColor: ws.color }}
                        />
                      </button>
                    </RailTooltip>
                  );
                }

                return (
                  <div
                    key={ws.id}
                    className={cn(
                      'group flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] transition-all',
                      isActive
                        ? 'bg-indigo-500/10 text-slate-900 ring-1 ring-indigo-500/25 dark:bg-white/[0.07] dark:text-white dark:ring-indigo-400/25'
                        : 'text-slate-600 hover:bg-black/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-slate-100'
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveWorkspaceId(ws.id);
                        setActiveThreadId(null);
                        if (pathname !== '/') router.push('/');
                        onNavigate?.();
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span
                        className="size-2 shrink-0 rounded-full shadow-xs"
                        style={{ backgroundColor: ws.color }}
                      />
                      <WorkspaceIcon
                        icon={ws.icon}
                        className={cn(
                          'size-3.5 shrink-0',
                          isActive
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-slate-400 dark:text-slate-500'
                        )}
                      />
                      <span className="truncate font-medium">{ws.name}</span>
                    </button>

                    <span
                      className={cn(
                        'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums transition-opacity',
                        isActive
                          ? 'bg-indigo-500/15 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300'
                          : 'bg-black/[0.04] text-slate-500 dark:bg-white/[0.06] dark:text-slate-400',
                        'group-hover:hidden group-focus-within:hidden'
                      )}
                    >
                      {count}
                    </span>

                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Workspace options for ${ws.name}`}
                            className="hidden size-6 shrink-0 text-slate-500 group-focus-within:inline-flex group-hover:inline-flex hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                          >
                            <MoreHorizontal className="size-3.5" />
                          </Button>
                        }
                      />
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onClick={() => openEditWsModal(ws)}>
                          <Pencil className="size-3.5" />
                          Edit workspace
                        </DropdownMenuItem>
                        {ws.id !== 'ws-general' && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => void deleteWorkspace(ws.id)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                              Delete workspace
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 2: Threads (Expanded only) */}
          {!collapsed && (
            <>
              <div className="border-t border-black/[0.06] dark:border-white/[0.06]" />

              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Threads
                    </span>
                    <span className="rounded-full bg-black/[0.05] px-1.5 py-0.2 text-[10px] font-medium tabular-nums text-slate-500 dark:bg-white/[0.06] dark:text-slate-400">
                      {visibleThreads.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAllWorkspaces((v) => !v)}
                    className={cn(
                      'rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                      showAllWorkspaces
                        ? 'bg-indigo-500/10 text-indigo-600 ring-1 ring-indigo-500/20 dark:bg-indigo-400/15 dark:text-indigo-300'
                        : 'text-slate-500 hover:bg-black/[0.04] hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-slate-200'
                    )}
                  >
                    {showAllWorkspaces ? 'All Spaces' : 'This Space'}
                  </button>
                </div>

                {/* Inline Search Bar */}
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search threads..."
                    aria-label="Search threads"
                    className="h-8 w-full rounded-lg border border-black/[0.07] bg-black/[0.025] pr-7 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500/40 focus:bg-white/80 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400/40 dark:focus:bg-white/[0.05]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear thread search"
                      className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-black/[0.06] hover:text-slate-700 dark:text-slate-500 dark:hover:bg-white/[0.08] dark:hover:text-slate-200"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>

                {visibleThreads.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-black/[0.08] bg-black/[0.015] px-3 py-3.5 text-center dark:border-white/[0.08] dark:bg-white/[0.015]">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {searchQuery
                        ? 'No matching threads'
                        : `No threads in ${activeWorkspace?.name ?? 'Workspace'} yet`}
                    </p>
                    {searchQuery ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        Clear search
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleNewThread}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        <Plus className="size-3" />
                        Start one
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pinnedThreads.length > 0 && (
                      <div className="space-y-0.5">
                        <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          Pinned
                        </div>
                        {pinnedThreads.map((thread) => (
                          <ThreadRow
                            key={thread.id}
                            thread={thread}
                            isActive={thread.id === activeThreadId}
                            isRenaming={renamingThreadId === thread.id}
                            renameValue={renameValue}
                            nowMs={nowMs}
                            workspaces={workspaces}
                            customModels={customModels}
                            onSelect={() => {
                              setActiveThreadId(thread.id);
                              if (pathname !== '/') router.push('/');
                              onNavigate?.();
                            }}
                            onTogglePin={() => void togglePinThread(thread.id)}
                            onStartRename={() => {
                              setRenamingThreadId(thread.id);
                              setRenameValue(thread.title);
                            }}
                            onChangeRename={setRenameValue}
                            onConfirmRename={() => {
                              const next = renameValue.trim();
                              if (next) void renameThread(thread.id, next);
                              setRenamingThreadId(null);
                            }}
                            onCancelRename={() => setRenamingThreadId(null)}
                            onMove={(wsId) =>
                              void moveThreadToWorkspace(thread.id, wsId)
                            }
                            onDelete={() => void deleteThread(thread.id)}
                          />
                        ))}
                      </div>
                    )}

                    {recentThreads.length > 0 && (
                      <div className="space-y-0.5">
                        {pinnedThreads.length > 0 && (
                          <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                            Recent
                          </div>
                        )}
                        {recentThreads.map((thread) => (
                          <ThreadRow
                            key={thread.id}
                            thread={thread}
                            isActive={thread.id === activeThreadId}
                            isRenaming={renamingThreadId === thread.id}
                            renameValue={renameValue}
                            nowMs={nowMs}
                            workspaces={workspaces}
                            customModels={customModels}
                            onSelect={() => {
                              setActiveThreadId(thread.id);
                              if (pathname !== '/') router.push('/');
                              onNavigate?.();
                            }}
                            onTogglePin={() => void togglePinThread(thread.id)}
                            onStartRename={() => {
                              setRenamingThreadId(thread.id);
                              setRenameValue(thread.title);
                            }}
                            onChangeRename={setRenameValue}
                            onConfirmRename={() => {
                              const next = renameValue.trim();
                              if (next) void renameThread(thread.id, next);
                              setRenamingThreadId(null);
                            }}
                            onCancelRename={() => setRenamingThreadId(null)}
                            onMove={(wsId) =>
                              void moveThreadToWorkspace(thread.id, wsId)
                            }
                            onDelete={() => void deleteThread(thread.id)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="border-t border-black/[0.06] dark:border-white/[0.06]" />

              {/* Section 3: Collapsible Prompt Presets */}
              <div>
                <button
                  type="button"
                  onClick={() => setPresetsExpanded((v) => !v)}
                  aria-expanded={presetsExpanded}
                  className="mb-1.5 flex w-full items-center justify-between px-1 text-left transition-colors hover:text-slate-700 dark:hover:text-slate-300"
                >
                  <span className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Prompt Presets
                    </span>
                    <span className="rounded-full bg-black/[0.05] px-1.5 py-0.2 text-[10px] font-medium tabular-nums text-slate-500 dark:bg-white/[0.06] dark:text-slate-400">
                      {PROMPT_PRESETS.length}
                    </span>
                  </span>
                  <ChevronDown
                    className={cn(
                      'size-3.5 text-slate-400 transition-transform duration-150 dark:text-slate-500',
                      !presetsExpanded && '-rotate-90'
                    )}
                  />
                </button>

                {presetsExpanded && (
                  <div className="space-y-1">
                    {PROMPT_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handlePresetClick(preset)}
                        className="group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-600 transition-all hover:bg-black/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-slate-100"
                      >
                        <span className="truncate font-medium">
                          {preset.title}
                        </span>
                        <span className="shrink-0 rounded-full bg-indigo-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-indigo-600 ring-1 ring-indigo-500/20 dark:bg-indigo-400/15 dark:text-indigo-300 dark:ring-indigo-400/25">
                          {preset.command}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </ScrollArea>

      {/* Unified Footer Dock */}
      <div
        className={cn(
          'mt-auto shrink-0 border-t border-black/[0.06] bg-black/[0.015] dark:border-white/[0.06] dark:bg-white/[0.015]',
          collapsed ? 'p-2' : 'p-2.5'
        )}
      >
        <nav aria-label="Secondary navigation" className="space-y-1">
          <RailTooltip enabled={collapsed} label="Media Studio">
            <Link
              href="/studio"
              onClick={() => {
                setMode('studio');
                onNavigate?.();
              }}
              title="Media Studio"
              className={cn(
                'flex items-center rounded-lg text-[13px] transition-all',
                collapsed
                  ? 'mx-auto size-9 justify-center p-0'
                  : 'gap-2.5 px-2.5 py-2',
                pathname === '/studio'
                  ? 'bg-indigo-500/10 font-medium text-indigo-700 ring-1 ring-indigo-500/25 dark:bg-white/[0.08] dark:text-white dark:ring-white/[0.12]'
                  : 'text-slate-600 hover:bg-black/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-slate-100'
              )}
            >
              <Video className="size-4 shrink-0" strokeWidth={1.75} />
              {!collapsed && (
                <>
                  <span className="flex-1 truncate">Media Studio</span>
                  <Sparkles
                    className="size-3.5 shrink-0 text-indigo-500 opacity-85 dark:text-indigo-400"
                    strokeWidth={1.75}
                  />
                </>
              )}
            </Link>
          </RailTooltip>

          <RailTooltip
            enabled={collapsed}
            label={`Settings & BYOK (${hasLiveApi ? 'BYOK Active' : 'Ready'})`}
          >
            <Link
              href="/settings"
              onClick={onNavigate}
              title="Settings & BYOK"
              className={cn(
                'relative flex items-center rounded-lg text-[13px] transition-all',
                collapsed
                  ? 'mx-auto size-9 justify-center p-0'
                  : 'gap-2.5 px-2.5 py-2',
                pathname === '/settings'
                  ? 'bg-indigo-500/10 font-medium text-indigo-700 ring-1 ring-indigo-500/25 dark:bg-white/[0.08] dark:text-white dark:ring-white/[0.12]'
                  : 'text-slate-600 hover:bg-black/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-slate-100'
              )}
            >
              <Settings className="size-4 shrink-0" strokeWidth={1.75} />
              {collapsed ? (
                <span
                  className={cn(
                    'absolute top-1.5 right-1.5 size-1.5 rounded-full',
                    hasLiveApi ? 'bg-emerald-500' : 'bg-amber-400'
                  )}
                />
              ) : (
                <>
                  <span className="flex-1 truncate">Settings & BYOK</span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium',
                      hasLiveApi
                        ? 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'bg-black/[0.05] text-slate-500 dark:bg-white/[0.06] dark:text-slate-400'
                    )}
                  >
                    <span
                      className={cn(
                        'size-1.5 rounded-full',
                        hasLiveApi ? 'bg-emerald-500' : 'bg-amber-400'
                      )}
                    />
                    {hasLiveApi ? 'BYOK Active' : 'Ready'}
                  </span>
                </>
              )}
            </Link>
          </RailTooltip>

          <RailTooltip enabled={collapsed} label="Feature Tour">
            <button
              type="button"
              onClick={() => {
                router.push('/');
                startFeatureTour(0);
                onNavigate?.();
              }}
              title="Replay Feature Tour"
              className={cn(
                'flex items-center rounded-lg text-xs text-slate-500 transition-all hover:bg-black/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-slate-100',
                collapsed
                  ? 'mx-auto size-9 justify-center p-0'
                  : 'w-full gap-2.5 px-2.5 py-1.5'
              )}
            >
              <HelpCircle className="size-4 shrink-0" strokeWidth={1.75} />
              {!collapsed && <span>Feature Tour</span>}
            </button>
          </RailTooltip>
        </nav>

        {/* Compact Account Card */}
        <div className="mt-2 border-t border-black/[0.06] pt-2 dark:border-white/[0.06]">
          <Suspense
            fallback={
              <div
                className={cn(
                  'animate-pulse rounded-xl bg-black/[0.05] dark:bg-white/[0.06]',
                  collapsed ? 'mx-auto size-9' : 'h-10 w-full'
                )}
              />
            }
          >
            <Show when="signed-in">
              {collapsed ? (
                <div className="flex justify-center py-0.5">
                  <UserButton />
                </div>
              ) : (
                <div className="flex items-center gap-2.5 rounded-xl border border-black/[0.06] bg-white/60 px-2.5 py-1.5 shadow-2xs dark:border-white/[0.07] dark:bg-white/[0.03]">
                  <UserButton />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                      Looma Account
                    </div>
                    <div className="truncate text-[10px] text-slate-400 dark:text-slate-500">
                      Cloud sync enabled
                    </div>
                  </div>
                </div>
              )}
            </Show>

            <Show when="signed-out">
              {collapsed ? (
                <SignInButton mode="modal">
                  <button
                    type="button"
                    title="Sign in"
                    aria-label="Sign in"
                    className="mx-auto flex size-9 items-center justify-center rounded-xl border border-black/[0.07] bg-white/60 text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
                  >
                    <LogIn className="size-4" strokeWidth={1.75} />
                  </button>
                </SignInButton>
              ) : (
                <SignInButton mode="modal">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between rounded-xl border border-black/[0.07] bg-white/60 px-2.5 py-2 text-left transition-all hover:border-indigo-500/30 hover:bg-white/90 dark:border-white/[0.08] dark:bg-white/[0.03] dark:hover:border-indigo-400/30 dark:hover:bg-white/[0.06]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-slate-800 dark:text-slate-100">
                        Sign in to Looma
                      </div>
                      <div className="truncate text-[10px] text-slate-400 dark:text-slate-500">
                        Sync threads & BYOK
                      </div>
                    </div>
                    <LogIn
                      className="size-3.5 shrink-0 text-indigo-500 dark:text-indigo-400"
                      strokeWidth={1.75}
                    />
                  </button>
                </SignInButton>
              )}
            </Show>
          </Suspense>
        </div>
      </div>

      {/* Create / Edit Workspace Dialog */}
      <Dialog open={wsModalOpen} onOpenChange={setWsModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingWs ? `Edit "${editingWs.name}"` : 'New Workspace'}
            </DialogTitle>
            <DialogDescription>
              Organize threads and configure an automatic system prompt for this
              workspace.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Workspace Name</label>
              <Input
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                placeholder="e.g., Product Design"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium">Color & Icon</label>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {WORKSPACE_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setWsColor(color)}
                      className={cn(
                        'size-6 rounded-full border-2 transition-transform',
                        wsColor === color
                          ? 'scale-110 border-foreground'
                          : 'border-transparent'
                      )}
                      style={{ backgroundColor: color }}
                      aria-label={`Color ${color}`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  {Object.entries(WORKSPACE_ICON_MAP).map(([key, Icon]) => (
                    <Button
                      key={key}
                      type="button"
                      variant={wsIcon === key ? 'secondary' : 'ghost'}
                      size="icon-xs"
                      onClick={() => setWsIcon(key)}
                      aria-label={`Icon ${key}`}
                    >
                      <Icon className="size-3.5" />
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium">
                Workspace System Prompt (optional)
              </label>
              <Textarea
                value={wsSystemPrompt}
                onChange={(e) => setWsSystemPrompt(e.target.value)}
                placeholder="Instructions injected automatically into every chat turn in this workspace..."
                rows={3}
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setWsModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!wsName.trim()}
              onClick={() => void handleSaveWorkspace()}
            >
              {editingWs ? 'Save Changes' : 'Create Workspace'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
          'hidden h-full shrink-0 border-r border-black/[0.06] transition-[width] duration-200 ease-out lg:block dark:border-white/[0.07]',
          isLeftRailCollapsed ? 'w-[64px]' : 'w-[260px]'
        )}
      >
        <RailContent collapsed={isLeftRailCollapsed} />
      </aside>

      {/* Mobile Drawer */}
      {isCompactViewport && (
        <Sheet open={isMobileRailOpen} onOpenChange={setMobileRailOpen}>
          <SheetContent
            side="left"
            className="w-[280px] border-r border-black/[0.06] bg-transparent p-0 dark:border-white/[0.07]"
            showCloseButton={false}
          >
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
