'use client';

import {
  memo,
  type ReactElement,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Show, SignInButton, UserButton, useUser } from '@clerk/nextjs';
import {
  ArrowRight,
  Check,
  ChevronDown,
  FolderInput,
  HelpCircle,
  KeyRound,
  LogIn,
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
import { useShallow } from 'zustand/react/shallow';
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
import {
  useWorkspaceStore,
  type WorkspaceThread,
} from '@/stores/useWorkspaceStore';
import type { CustomModelItem, WorkspaceItem } from '@/types/ai';
import { LoomaMark } from './LoomaMark';

const WORKSPACE_COLORS = [
  '#E04422',
  '#15803D',
  '#D97706',
  '#0F766E',
  '#334155',
  '#B91C1C',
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
  shortcut,
  children,
}: {
  enabled: boolean;
  label: string;
  shortcut?: string;
  children: ReactElement;
}) {
  if (!enabled) return children;
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="right" sideOffset={8} className="flex items-center gap-2">
        <span>{label}</span>
        {shortcut && (
          <kbd className="rounded border border-current/20 px-1 py-0.5 font-mono text-[10px] opacity-80">
            {shortcut}
          </kbd>
        )}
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

const ThreadRow = memo(function ThreadRow({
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
  const otherWorkspaces = workspaces.filter(
    (ws) => ws.id !== thread.workspaceId
  );

  if (isRenaming) {
    return (
      <div className="flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2 py-1">
        <Input
          value={renameValue}
          onChange={(e) => onChangeRename(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onConfirmRename();
            if (e.key === 'Escape') onCancelRename();
          }}
          className="h-6 flex-1 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-0"
          autoFocus
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onConfirmRename}
          aria-label="Confirm rename"
          className="size-6 text-[var(--status-live)]"
        >
          <Check className="size-3" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onCancelRename}
          aria-label="Cancel rename"
          className="size-6"
        >
          <X className="size-3" />
        </Button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'group relative flex items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] transition-colors',
        isActive
          ? 'border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
          : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]'
      )}
    >
      {isActive && (
        <span
          aria-hidden="true"
          className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-r bg-[var(--accent-primary)]"
        />
      )}

      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
        title={thread.title}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          {modelDef?.iconPath ? (
            <Image
              src={modelDef.iconPath}
              alt={modelDef.name}
              width={13}
              height={13}
              className="size-3.5 shrink-0 opacity-85"
            />
          ) : (
            <LoomaMark className="size-3.5 text-[var(--text-secondary)]" />
          )}
        </span>
        <span className="truncate font-medium leading-tight">
          {thread.title}
        </span>
      </button>

      {/* Idle Timestamp & Pin Marker */}
      <div
        className={cn(
          'shrink-0 items-center gap-1 font-mono text-[10px] tabular-nums text-[var(--text-muted)]',
          menuOpen
            ? 'hidden'
            : 'flex group-focus-within:hidden group-hover:hidden'
        )}
      >
        {thread.isPinned && (
          <Pin
            className="size-2.5 text-[var(--accent-primary)]"
            strokeWidth={2}
          />
        )}
        <span>{relativeTime}</span>
      </div>

      {/* Quick Actions on Hover: Pin, Inline Rename, Move (if >1 ws), Delete */}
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
          className="size-5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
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
          className="size-5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <Pencil className="size-3" />
        </Button>

        {otherWorkspaces.length > 0 && (
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  title="Move to workspace"
                  aria-label={`Move ${thread.title} to workspace`}
                  className="size-5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <FolderInput className="size-3" />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
                Move to workspace
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {otherWorkspaces.map((ws) => (
                <DropdownMenuItem key={ws.id} onClick={() => onMove(ws.id)}>
                  <span
                    className="size-1.5 rounded-[2px]"
                    style={{ backgroundColor: ws.color }}
                  />
                  <span className="truncate">{ws.name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onDelete}
          title="Delete thread"
          aria-label={`Delete thread ${thread.title}`}
          className="size-5 text-[var(--text-muted)] hover:text-destructive"
        >
          <Trash2 className="size-3" />
        </Button>
      </div>
    </div>
  );
});

const RailContent = memo(function RailContent({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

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
  } = useWorkspaceStore(
    useShallow((s) => ({
      workspaces: s.workspaces,
      activeWorkspaceId: s.activeWorkspaceId,
      activeThreadId: s.activeThreadId,
      threads: s.threads,
      customModels: s.customModels,
      connectedProviders: s.connectedProviders,
      isLeftRailCollapsed: s.isLeftRailCollapsed,
      setActiveWorkspaceId: s.setActiveWorkspaceId,
      setActiveThreadId: s.setActiveThreadId,
      setDraft: s.setDraft,
      setMode: s.setMode,
      toggleLeftRail: s.toggleLeftRail,
      createWorkspace: s.createWorkspace,
      updateWorkspace: s.updateWorkspace,
      deleteWorkspace: s.deleteWorkspace,
      renameThread: s.renameThread,
      togglePinThread: s.togglePinThread,
      moveThreadToWorkspace: s.moveThreadToWorkspace,
      deleteThread: s.deleteThread,
      startFeatureTour: s.startFeatureTour,
    }))
  );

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

  // Global keyboard shortcuts (Cmd/Ctrl+N for new thread, Cmd/Ctrl+\ for rail toggle)
  useEffect(() => {
    if (onNavigate) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        toggleLeftRail();
        return;
      }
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
  }, [handleNewThread, onNavigate, toggleLeftRail]);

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
    setWsColor(WORKSPACE_COLORS[0]);
    setWsSystemPrompt('');
    setWsModalOpen(true);
  };

  const openEditWsModal = (ws: WorkspaceItem) => {
    setEditingWs(ws);
    setWsName(ws.name);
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
        icon: 'folder',
        color: wsColor,
        systemPrompt: wsSystemPrompt.trim() || null,
      });
    } else {
      await createWorkspace({
        name: trimmed,
        icon: 'folder',
        color: wsColor,
        systemPrompt: wsSystemPrompt.trim() || null,
      });
    }
    setWsModalOpen(false);
  };

  const hasLiveApi = connectedProviders.length > 0;

  return (
    <div className="flex h-full flex-col bg-[var(--bg-surface)] text-[var(--text-primary)]">
      {/* Top Brand Header */}
      <div
        className={cn(
          'flex h-14 shrink-0 items-center border-b border-[var(--border-hairline)]',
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
              <div className="flex size-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] transition-colors group-hover:border-[var(--accent-primary)]">
                <LoomaMark className="size-4" />
              </div>
              <span className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                Looma
              </span>
            </Link>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={toggleLeftRail}
                    aria-label="Toggle sidebar"
                    className="hidden size-7 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] lg:inline-flex"
                  >
                    <PanelLeftClose className="size-4" strokeWidth={1.75} />
                  </Button>
                }
              />
              <TooltipContent side="bottom" sideOffset={6} className="flex items-center gap-2">
                <span>{isLeftRailCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}</span>
                <kbd className="rounded border border-current/20 px-1 py-0.5 font-mono text-[10px]">
                  ⌘\
                </kbd>
              </TooltipContent>
            </Tooltip>
          </>
        ) : (
          <RailTooltip enabled label="Expand sidebar" shortcut="⌘\">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={toggleLeftRail}
              title="Expand sidebar (⌘\)"
              aria-label="Expand sidebar"
              className="size-9 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <PanelLeftOpen className="size-4" strokeWidth={1.75} />
            </Button>
          </RailTooltip>
        )}
      </div>

      {/* Primary New Thread CTA */}
      <div className={cn('shrink-0 pt-3 pb-2', collapsed ? 'px-2' : 'px-3.5')}>
        <RailTooltip enabled={collapsed} label="New Thread" shortcut="⌘N">
          <button
            type="button"
            onClick={handleNewThread}
            title="New Thread (⌘N)"
            aria-label="New Thread"
            className={cn(
              'flex w-full items-center rounded-lg bg-[var(--accent-primary)] text-[var(--accent-ink)] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_1px_2px_rgba(20,20,19,0.14)] transition-all duration-150 hover:-translate-y-[0.5px] hover:bg-[var(--accent-primary-hover)] active:translate-y-0',
              collapsed
                ? 'mx-auto size-9 justify-center p-0'
                : 'h-9 justify-between px-3 text-[13px] font-medium'
            )}
          >
            <span className="flex items-center gap-2">
              <Plus className="size-4 shrink-0" strokeWidth={2.2} />
              {!collapsed && <span>New Thread</span>}
            </span>
            {!collapsed && (
              <kbd className="rounded bg-black/15 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-current">
                ⌘N
              </kbd>
            )}
          </button>
        </RailTooltip>
      </div>

      {/* Main Scrollable Navigation */}
      <ScrollArea className="min-h-0 flex-1">
        <div className={cn('space-y-4 py-2', collapsed ? 'px-2' : 'px-3.5')}>
          {/* Section 1: WORKSPACES */}
          <div>
            {!collapsed && (
              <div className="mb-1.5 flex items-center justify-between px-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Workspaces
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={openCreateWsModal}
                  title="Create workspace"
                  aria-label="Create workspace"
                  className="size-5 rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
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
                      label={`${ws.name} (${String(count).padStart(2, '0')})`}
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
                          'relative flex size-9 items-center justify-center rounded-md border transition-colors',
                          isActive
                            ? 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                            : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]'
                        )}
                      >
                        <span
                          className="size-2.5 rounded-[2px]"
                          style={{ backgroundColor: ws.color }}
                        />
                        {isActive && (
                          <span className="absolute top-2 bottom-2 left-0 w-[2px] rounded-r bg-[var(--accent-primary)]" />
                        )}
                      </button>
                    </RailTooltip>
                  );
                }

                return (
                  <div
                    key={ws.id}
                    className={cn(
                      'group relative flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors',
                      isActive
                        ? 'border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                        : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]'
                    )}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-r bg-[var(--accent-primary)]"
                      />
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setActiveWorkspaceId(ws.id);
                        setActiveThreadId(null);
                        if (pathname !== '/') router.push('/');
                        onNavigate?.();
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <span
                        className="size-1.5 shrink-0 rounded-[2px]"
                        style={{ backgroundColor: ws.color }}
                      />
                      <span className="truncate font-medium">{ws.name}</span>
                    </button>

                    {count > 0 && (
                      <span className="shrink-0 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-secondary)] ring-1 ring-[var(--border-hairline)] group-focus-within:hidden group-hover:hidden">
                        {count}
                      </span>
                    )}

                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Workspace options for ${ws.name}`}
                            className="hidden size-5 shrink-0 text-[var(--text-muted)] group-focus-within:inline-flex group-hover:inline-flex hover:text-[var(--text-primary)]"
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

          {/* Section 2: THREADS (Expanded only) */}
          {!collapsed && (
            <>
              <div className="border-t border-[var(--border-hairline)]" />

              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Threads
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAllWorkspaces((v) => !v)}
                    className={cn(
                      'rounded px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors',
                      showAllWorkspaces
                        ? 'border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {showAllWorkspaces ? 'All Spaces' : 'Space'}
                  </button>
                </div>

                {/* Recessed Search Input */}
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search threads..."
                    aria-label="Search threads"
                    className="h-8 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] pr-9 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)] focus:outline-none"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear thread search"
                      className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="size-3" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => searchInputRef.current?.focus()}
                      aria-label="Focus thread search"
                      className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 py-0.2 font-mono text-[9px] tabular-nums text-[var(--text-muted)]"
                    >
                      ⌘F
                    </button>
                  )}
                </div>

                {visibleThreads.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3 py-3.5 text-center">
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {searchQuery
                        ? 'No matching threads'
                        : `No sessions in ${activeWorkspace?.name ?? 'Workspace'}`}
                    </p>
                    {searchQuery ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                      >
                        Clear search
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleNewThread}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                      >
                        <span>Start a thread</span>
                        <ArrowRight className="size-3" />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pinnedThreads.length > 0 && (
                      <div className="space-y-0.5">
                        <div className="px-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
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
                        <div className="px-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Recent
                        </div>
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

              <div className="border-t border-[var(--border-hairline)]" />

              {/* Section 3: Collapsible PROMPT PRESETS */}
              <div>
                <button
                  type="button"
                  onClick={() => setPresetsExpanded((v) => !v)}
                  aria-expanded={presetsExpanded}
                  className="mb-1.5 flex w-full items-center justify-between px-1 text-left transition-colors hover:text-[var(--text-primary)]"
                >
                  <span className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Prompt Presets
                    </span>
                  </span>
                  <ChevronDown
                    className={cn(
                      'size-3.5 text-[var(--text-muted)] transition-transform duration-150',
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
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      >
                        <span className="truncate font-medium">
                          {preset.title}
                        </span>
                        <kbd className="shrink-0 rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-primary)] shadow-[0_1px_0_var(--border-hairline)]">
                          {preset.command}
                        </kbd>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </ScrollArea>

      {/* Unified Studio Utility Footer */}
      <div
        className={cn(
          'mt-auto shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40',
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
                'flex items-center rounded-md text-[12.5px] transition-colors',
                collapsed
                  ? 'mx-auto size-9 justify-center p-0'
                  : 'gap-2.5 px-2.5 py-1.5',
                pathname === '/studio'
                  ? 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)]'
                  : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              )}
            >
              <Video className="size-4 shrink-0" strokeWidth={1.75} />
              {!collapsed && (
                <>
                  <span className="flex-1 truncate">Media Studio</span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    KLING
                  </span>
                </>
              )}
            </Link>
          </RailTooltip>

          <RailTooltip
            enabled={collapsed}
            label={`Settings & BYOK (${hasLiveApi ? 'BYOK' : 'Ready'})`}
          >
            <Link
              href="/settings"
              onClick={onNavigate}
              title="Settings & BYOK"
              className={cn(
                'relative flex items-center rounded-md text-[12.5px] transition-colors',
                collapsed
                  ? 'mx-auto size-9 justify-center p-0'
                  : 'gap-2.5 px-2.5 py-1.5',
                pathname === '/settings'
                  ? 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)]'
                  : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              )}
            >
              <Settings className="size-4 shrink-0" strokeWidth={1.75} />
              {collapsed ? (
                <span
                  className="absolute top-1.5 right-1.5 size-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--status-live)' }}
                />
              ) : (
                <>
                  <span className="flex-1 truncate">Settings & BYOK</span>
                  <span className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-secondary)]">
                    <span
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: 'var(--status-live)' }}
                    />
                    {hasLiveApi ? 'BYOK' : 'Ready'}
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
              title="Feature Tour"
              className={cn(
                'flex items-center rounded-md text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]',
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

        {/* Compact Account Row */}
        <div className="mt-2 border-t border-[var(--border-hairline)] pt-2">
          <Suspense
            fallback={
              <div
                className={cn(
                  'animate-pulse rounded-md bg-[var(--bg-subtle)]',
                  collapsed ? 'mx-auto size-9' : 'h-9 w-full'
                )}
              />
            }
          >
            <Show when="signed-in">
              {collapsed ? (
                <div className="flex justify-center py-0.5">
                  <UserButton
                    appearance={{
                      elements: {
                        userButtonPopoverCard:
                          'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-2xl z-[70]',
                      },
                    }}
                  />
                </div>
              ) : (
                <SignedInAccountCard hasLiveApi={hasLiveApi} />
              )}
            </Show>

            <Show when="signed-out">
              {collapsed ? (
                <RailTooltip enabled label="Sign in">
                  <SignInButton mode="modal">
                    <button
                      type="button"
                      title="Sign in"
                      aria-label="Sign in"
                      className="mx-auto flex size-9 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    >
                      <LogIn className="size-4" strokeWidth={1.75} />
                    </button>
                  </SignInButton>
                </RailTooltip>
              ) : (
                <SignInButton mode="modal">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-left transition-colors hover:border-[var(--border-strong)]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                        Sign in to Looma
                      </div>
                      <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                        Sync threads & keys
                      </div>
                    </div>
                    <LogIn
                      className="size-3.5 shrink-0 text-[var(--accent-primary)]"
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
              Organize sessions and configure an automatic system prompt for this
              workspace.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Workspace Name</label>
              <Input
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                placeholder="e.g., Systems Architecture"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium">
                Geometric Color Swatch
              </label>
              <div className="flex items-center gap-2">
                {WORKSPACE_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setWsColor(color)}
                    className={cn(
                      'size-6 rounded-[4px] border-2 transition-transform',
                      wsColor === color
                        ? 'scale-110 border-[var(--text-primary)]'
                        : 'border-transparent'
                    )}
                    style={{ backgroundColor: color }}
                    aria-label={`Color ${color}`}
                  />
                ))}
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
});

function SignedInAccountCard({ hasLiveApi }: { hasLiveApi: boolean }) {
  const { user, isLoaded } = useUser();
  const primaryEmail = user?.primaryEmailAddress?.emailAddress ?? '';
  const displayName =
    user?.fullName?.trim() ||
    user?.firstName?.trim() ||
    user?.username?.trim() ||
    (primaryEmail ? primaryEmail.split('@')[0] : '') ||
    (isLoaded ? 'Account' : 'Loading…');

  return (
    <div className="flex items-center gap-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5">
      <UserButton
        appearance={{
          elements: {
            userButtonPopoverCard:
              'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-2xl z-[70]',
          },
        }}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate text-xs font-medium text-[var(--text-primary)]">
            {displayName}
          </span>
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium',
              hasLiveApi
                ? 'border border-[var(--status-live)]/35 bg-[var(--status-live)]/10 text-[var(--status-live)]'
                : 'border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
            )}
          >
            {hasLiveApi ? (
              <KeyRound className="size-2.5 shrink-0" />
            ) : (
              <Sparkles className="size-2.5 shrink-0" />
            )}
            <span>{hasLiveApi ? 'BYOK' : 'Free'}</span>
          </span>
        </div>
        {primaryEmail && (
          <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
            {primaryEmail}
          </div>
        )}
      </div>
    </div>
  );
}

function LeftRailImpl() {
  const { isLeftRailCollapsed, isMobileRailOpen, setMobileRailOpen } =
    useWorkspaceStore(
      useShallow((s) => ({
        isLeftRailCollapsed: s.isLeftRailCollapsed,
        isMobileRailOpen: s.isMobileRailOpen,
        setMobileRailOpen: s.setMobileRailOpen,
      }))
    );
  const isCompactViewport = useMediaQuery('(max-width: 1023px)');

  return (
    <>
      {/* Desktop Collapsible Rail */}
      <aside
        aria-label="Workspace navigation"
        className={cn(
          'hidden h-full shrink-0 border-r border-[var(--border-hairline)] transition-[width] duration-200 ease-[cubic-bezier(0.2,0,0,1)] lg:block',
          isLeftRailCollapsed ? 'w-[60px]' : 'w-[256px]'
        )}
      >
        <RailContent collapsed={isLeftRailCollapsed} />
      </aside>

      {/* Mobile Drawer */}
      {isCompactViewport && (
        <Sheet open={isMobileRailOpen} onOpenChange={setMobileRailOpen}>
          <SheetContent
            side="left"
            className="w-[272px] border-r border-[var(--border-hairline)] bg-transparent p-0"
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

export const LeftRail = memo(LeftRailImpl);
