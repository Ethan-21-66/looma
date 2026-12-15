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
  Copy,
  Download,
  FileCode2,
  Filter,
  FolderInput,
  HelpCircle,
  Keyboard,
  KeyRound,
  LogIn,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { getModelById, resolveActiveModelId } from '@/lib/ai/registry';
import {
  triggerThreadJsonExport,
  triggerThreadMarkdownExport,
} from '@/lib/ai/share';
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
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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
import { useModifierKey } from '@/hooks/useModifierKey';
import {
  useWorkspaceStore,
  type WorkspaceThread,
} from '@/stores/useWorkspaceStore';
import type {
  CustomModelItem,
  PromptPresetItem,
  WorkspaceItem,
} from '@/types/ai';
import { LoomaMark } from './LoomaMark';
import {
  extractTemplateVariables,
  PresetVariablesModal,
} from './PresetVariablesModal';

const WORKSPACE_COLORS = [
  '#E04422',
  '#15803D',
  '#D97706',
  '#0F766E',
  '#334155',
  '#B91C1C',
] as const;

type DateGroupLabel = 'Today' | 'Yesterday' | 'Last 7 Days' | 'Older';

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

function getDateBucket(isoDate: string, nowMs: number): DateGroupLabel {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 'Today';
  const d = new Date(ts);
  const now = new Date(nowMs);
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfSevenDays = startOfToday - 6 * 86_400_000;

  if (ts >= startOfToday || d.toDateString() === now.toDateString()) {
    return 'Today';
  }
  if (ts >= startOfYesterday) return 'Yesterday';
  if (ts >= startOfSevenDays) return 'Last 7 Days';
  return 'Older';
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
  onDuplicate: () => void;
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
  onDuplicate,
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
          aria-label="Rename thread title"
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
        'group relative flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] transition-colors',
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

      <Tooltip>
        <TooltipTrigger
          render={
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
          }
        />
        <TooltipContent side="right" sideOffset={8} className="max-w-xs break-words">
          {thread.title}
        </TooltipContent>
      </Tooltip>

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

      {/* Hover & Keyboard-Reachable Actions Menu */}
      <div
        className={cn(
          'shrink-0 items-center gap-0.5 flex',
          menuOpen
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto'
        )}
      >
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="Thread actions"
                aria-label={`Thread actions for ${thread.title}`}
                className="size-6 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={onStartRename} className="gap-2 text-xs">
              <Pencil className="size-3.5" />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onTogglePin} className="gap-2 text-xs">
              {thread.isPinned ? (
                <>
                  <PinOff className="size-3.5" />
                  Unpin
                </>
              ) : (
                <>
                  <Pin className="size-3.5" />
                  Pin
                </>
              )}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onDuplicate} className="gap-2 text-xs">
              <Copy className="size-3.5" />
              Duplicate
            </DropdownMenuItem>
            {otherWorkspaces.length > 0 && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="gap-2 text-xs">
                  <FolderInput className="size-3.5" />
                  Move to Workspace
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-44">
                  {otherWorkspaces.map((ws) => (
                    <DropdownMenuItem
                      key={ws.id}
                      onClick={() => onMove(ws.id)}
                      className="gap-2 text-xs"
                    >
                      <span
                        className="size-2 rounded-[2px]"
                        style={{ backgroundColor: ws.color }}
                      />
                      <span className="truncate">{ws.name}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2 text-xs">
                <Download className="size-3.5" />
                Export Thread
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-44">
                <DropdownMenuItem
                  onClick={() =>
                    triggerThreadMarkdownExport({
                      title: thread.title,
                      messages:
                        useWorkspaceStore.getState().messagesByThread[
                          thread.id
                        ] ?? [],
                    })
                  }
                  className="text-xs"
                >
                  Markdown (.md)
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    triggerThreadJsonExport({
                      title: thread.title,
                      threadId: thread.id,
                      messages:
                        useWorkspaceStore.getState().messagesByThread[
                          thread.id
                        ] ?? [],
                    })
                  }
                  className="text-xs"
                >
                  JSON (.json)
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onDelete}
              className="gap-2 text-xs text-destructive focus:text-destructive"
            >
              <Trash2 className="size-3.5" />
              Delete (Trash)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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
  const { formatShortcut } = useModifierKey();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const {
    workspaces,
    activeWorkspaceId,
    activeThreadId,
    threads,
    trashedThreads,
    artifactsById,
    promptPresets,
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
    duplicateThread,
    deleteThread,
    restoreTrashedThread,
    permanentlyDeleteThread,
    emptyTrash,
    startFeatureTour,
    setShortcutsModalOpen,
  } = useWorkspaceStore(
    useShallow((s) => ({
      workspaces: s.workspaces,
      activeWorkspaceId: s.activeWorkspaceId,
      activeThreadId: s.activeThreadId,
      threads: s.threads,
      trashedThreads: s.trashedThreads,
      artifactsById: s.artifactsById,
      promptPresets: s.promptPresets,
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
      duplicateThread: s.duplicateThread,
      deleteThread: s.deleteThread,
      restoreTrashedThread: s.restoreTrashedThread,
      permanentlyDeleteThread: s.permanentlyDeleteThread,
      emptyTrash: s.emptyTrash,
      startFeatureTour: s.startFeatureTour,
      setShortcutsModalOpen: s.setShortcutsModalOpen,
    }))
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [remoteMatchedThreads, setRemoteMatchedThreads] = useState<
    WorkspaceThread[]
  >([]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const q = debouncedSearchQuery.trim();
    if (q.length < 2 || typeof fetch !== 'function') {
      return;
    }
    const controller = new AbortController();
    fetch(`/api/threads?q=${encodeURIComponent(q)}&limit=30`, {
      signal: controller.signal,
    })
      .then((res) => (res?.ok ? res.json() : null))
      .then(
        (
          data: {
            threads?: Array<{
              id: string;
              workspace_id: string | null;
              title: string;
              active_model: string;
              mode: WorkspaceThread['mode'];
              is_pinned: boolean;
              updated_at: string;
            }>;
          } | null
        ) => {
          if (!data || !Array.isArray(data.threads)) return;
          setRemoteMatchedThreads(
            data.threads.map((row) => ({
              id: row.id,
              workspaceId: row.workspace_id ?? activeWorkspaceId,
              title: row.title,
              activeModel: row.active_model,
              mode: row.mode,
              isPinned: row.is_pinned,
              updatedAt: row.updated_at,
            }))
          );
        }
      )
      .catch(() => {});
    return () => controller.abort();
  }, [debouncedSearchQuery, activeWorkspaceId]);
  const [showFilters, setShowFilters] = useState(false);
  const [filterModel, setFilterModel] = useState('all');
  const [filterDate, setFilterDate] = useState<'all' | 'today' | '7d'>('all');
  const [filterHasAttachment, setFilterHasAttachment] = useState(false);
  const [filterHasArtifact, setFilterHasArtifact] = useState(false);
  const [showAllWorkspaces, setShowAllWorkspaces] = useState(false);
  const [presetsExpanded, setPresetsExpanded] = useState(true);
  const [trashExpanded, setTrashExpanded] = useState(false);
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [variableModalPreset, setVariableModalPreset] =
    useState<PromptPresetItem | null>(null);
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

  const artifactThreadIds = useMemo(() => {
    const set = new Set<string>();
    for (const art of Object.values(artifactsById)) {
      if (art.threadId) set.add(art.threadId);
    }
    return set;
  }, [artifactsById]);

  const distinctThreadModels = useMemo(() => {
    const ids = new Set<string>();
    for (const t of threads) {
      ids.add(resolveActiveModelId(t.activeModel));
    }
    return Array.from(ids);
  }, [threads]);

  const visibleThreads = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();
    const needsMessages = filterHasAttachment || q.length > 0;
    const messageSnapshot = needsMessages
      ? useWorkspaceStore.getState().messagesByThread
      : null;
    const mergedMap = new Map<string, WorkspaceThread>();
    for (const t of threads) {
      mergedMap.set(t.id, t);
    }
    if (q.length >= 2) {
      for (const remote of remoteMatchedThreads) {
        if (!mergedMap.has(remote.id)) {
          mergedMap.set(remote.id, remote);
        }
      }
    }
    return Array.from(mergedMap.values())
      .filter((t) =>
        showAllWorkspaces ? true : t.workspaceId === activeWorkspaceId
      )
      .filter((t) => {
        if (filterModel !== 'all' && resolveActiveModelId(t.activeModel) !== filterModel) {
          return false;
        }
        if (filterDate !== 'all') {
          const ts = Date.parse(t.updatedAt);
          if (Number.isFinite(ts)) {
            const ageMs = nowMs - ts;
            if (filterDate === 'today' && ageMs > 86_400_000) return false;
            if (filterDate === '7d' && ageMs > 7 * 86_400_000) return false;
          }
        }
        const msgs = messageSnapshot ? (messageSnapshot[t.id] ?? []) : [];
        if (
          filterHasAttachment &&
          !msgs.some((m) => (m.attachments?.length ?? 0) > 0)
        ) {
          return false;
        }
        if (filterHasArtifact && !artifactThreadIds.has(t.id)) {
          return false;
        }
        if (!q) return true;
        if (t.title.toLowerCase().includes(q)) return true;
        return msgs.some((m) => m.content.toLowerCase().includes(q));
      })
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
  }, [
    threads,
    remoteMatchedThreads,
    showAllWorkspaces,
    activeWorkspaceId,
    filterModel,
    filterDate,
    filterHasAttachment,
    filterHasArtifact,
    debouncedSearchQuery,
    artifactThreadIds,
    nowMs,
  ]);

  const pinnedThreads = useMemo(
    () => visibleThreads.filter((t) => Boolean(t.isPinned)),
    [visibleThreads]
  );

  const groupedRecentBuckets = useMemo(() => {
    const nonPinned = visibleThreads.filter((t) => !t.isPinned);
    const buckets: Record<DateGroupLabel, WorkspaceThread[]> = {
      Today: [],
      Yesterday: [],
      'Last 7 Days': [],
      Older: [],
    };
    for (const thread of nonPinned) {
      buckets[getDateBucket(thread.updatedAt, nowMs)].push(thread);
    }
    return (
      ['Today', 'Yesterday', 'Last 7 Days', 'Older'] as DateGroupLabel[]
    )
      .map((label) => ({ label, items: buckets[label] }))
      .filter((group) => group.items.length > 0);
  }, [visibleThreads, nowMs]);

  const handleNewThread = useCallback(() => {
    setActiveThreadId(null);
    setMode('chat');
    if (pathname !== '/workspace') {
      router.push('/workspace');
    }
    onNavigate?.();
  }, [setActiveThreadId, setMode, pathname, router, onNavigate]);

  // Global keyboard shortcuts (Cmd/Ctrl+N, Cmd/Ctrl+\, Cmd/Ctrl+F)
  useEffect(() => {
    if (onNavigate) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        toggleLeftRail();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        if (!isLeftRailCollapsed && searchInputRef.current) {
          e.preventDefault();
          searchInputRef.current.focus();
        }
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
  }, [handleNewThread, isLeftRailCollapsed, onNavigate, toggleLeftRail]);

  const applyResolvedPreset = (resolvedPrompt: string, preset: PromptPresetItem) => {
    const isInThread = pathname.startsWith('/c/') && Boolean(activeThreadId);
    if (isInThread && activeThreadId) {
      setDraft(activeThreadId, resolvedPrompt);
      setMode(preset.mode);
    } else {
      setActiveThreadId(null);
      setDraft('new', resolvedPrompt);
      setMode(preset.mode);
      if (pathname !== '/workspace') {
        router.push('/workspace');
      }
    }
    toast.success(`Loaded preset: ${preset.title}`);
    onNavigate?.();
  };

  const handlePresetClick = (preset: PromptPresetItem) => {
    const vars = extractTemplateVariables(preset.prompt);
    if (vars.length > 0) {
      setVariableModalPreset(preset);
      return;
    }
    applyResolvedPreset(preset.prompt, preset);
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
  const activeFilterCount =
    (filterModel !== 'all' ? 1 : 0) +
    (filterDate !== 'all' ? 1 : 0) +
    (filterHasAttachment ? 1 : 0) +
    (filterHasArtifact ? 1 : 0);

  const renderThreadItem = (thread: WorkspaceThread) => (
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
        router.push(`/c/${thread.id}`);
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
      onDuplicate={() => {
        const newId = duplicateThread(thread.id);
        if (newId) router.push(`/c/${newId}`);
        onNavigate?.();
      }}
      onMove={(wsId) => void moveThreadToWorkspace(thread.id, wsId)}
      onDelete={() => void deleteThread(thread.id)}
    />
  );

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
              href="/workspace"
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
                  {formatShortcut('\\')}
                </kbd>
              </TooltipContent>
            </Tooltip>
          </>
        ) : (
          <RailTooltip enabled label="Expand sidebar" shortcut={formatShortcut('\\')}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={toggleLeftRail}
              title={`Expand sidebar (${formatShortcut('\\')})`}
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
        <RailTooltip enabled={collapsed} label="New Thread" shortcut={formatShortcut('N')}>
          <button
            type="button"
            onClick={handleNewThread}
            title={`New Thread (${formatShortcut('N')})`}
            aria-label={collapsed ? 'New Thread' : undefined}
            className={cn(
              'flex w-full items-center rounded-lg bg-[var(--accent-fill-strong)] text-[var(--accent-ink)] transition-all duration-150 hover:opacity-95 active:translate-y-0',
              collapsed
                ? 'mx-auto size-9 justify-center p-0'
                : 'min-h-[40px] justify-between px-3 text-[13px] font-medium'
            )}
          >
            <span className="flex items-center gap-2">
              <Plus className="size-4 shrink-0" strokeWidth={2.2} />
              {!collapsed && <span>New Thread</span>}
            </span>
            {!collapsed && (
              <kbd
                aria-hidden="true"
                className="rounded bg-black/15 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-current"
              >
                {formatShortcut('N')}
              </kbd>
            )}
          </button>
        </RailTooltip>
      </div>

      {/* Main Scrollable Navigation */}
      <ScrollArea className="min-h-0 flex-1">
        <div className={cn('space-y-4 py-2', collapsed ? 'px-2' : 'px-3.5')}>
          {/* Section 1: WORKSPACE SWITCHER DROPDOWN */}
          <div>
            {collapsed ? (
              <Tooltip>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            aria-label={`Switch workspace (${activeWorkspace?.name ?? 'Workspace'})`}
                            className="mx-auto flex size-9 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-subtle)]"
                          >
                            <span
                              className="size-2.5 rounded-[2px]"
                              style={{
                                backgroundColor:
                                  activeWorkspace?.color ?? '#E04422',
                              }}
                            />
                          </button>
                        }
                      />
                    }
                  />
                  <DropdownMenuContent side="right" className="w-52">
                    <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {workspaces.map((ws) => (
                      <DropdownMenuItem
                        key={ws.id}
                        onClick={() => {
                          setActiveWorkspaceId(ws.id);
                          setActiveThreadId(null);
                          if (pathname !== '/workspace') router.push('/workspace');
                        }}
                        className="gap-2 text-xs"
                      >
                        <span
                          className="size-2 rounded-[2px]"
                          style={{ backgroundColor: ws.color }}
                        />
                        <span className="flex-1 truncate">{ws.name}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <TooltipContent side="right" sideOffset={8}>
                  {activeWorkspace?.name ?? 'Workspace'}
                </TooltipContent>
              </Tooltip>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Workspaces
                  </span>
                  <div className="flex items-center gap-0.5">
                    {activeWorkspace && (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => openEditWsModal(activeWorkspace)}
                              title={`Edit ${activeWorkspace.name}`}
                              aria-label={`Edit workspace ${activeWorkspace.name}`}
                              className="size-5 rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                            >
                              <Pencil className="size-3" />
                            </Button>
                          }
                        />
                        <TooltipContent side="bottom">
                          Edit {activeWorkspace.name}
                        </TooltipContent>
                      </Tooltip>
                    )}
                    <Tooltip>
                      <TooltipTrigger
                        render={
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
                        }
                      />
                      <TooltipContent side="bottom">
                        Create workspace
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <button
                        type="button"
                        aria-label={`${activeWorkspace?.name ?? 'General'} — Workspace switcher`}
                        className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="size-2 shrink-0 rounded-[2px]"
                            style={{
                              backgroundColor:
                                activeWorkspace?.color ?? '#E04422',
                            }}
                          />
                          <span className="truncate">
                            {activeWorkspace?.name ?? 'General'}
                          </span>
                        </span>
                        <ChevronDown className="size-3.5 shrink-0 text-[var(--text-muted)]" />
                      </button>
                    }
                  />
                  <DropdownMenuContent align="start" className="w-60">
                    <DropdownMenuLabel className="text-[11px] font-medium text-[var(--text-muted)]">
                      Switch Workspace
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {workspaces.map((ws) => {
                      const isActive = ws.id === activeWorkspaceId;
                      return (
                        <DropdownMenuItem
                          key={ws.id}
                          onClick={() => {
                            setActiveWorkspaceId(ws.id);
                            setActiveThreadId(null);
                            if (pathname !== '/workspace') router.push('/workspace');
                            onNavigate?.();
                          }}
                          className="flex items-center gap-2 text-xs"
                        >
                          <span
                            className="size-2 shrink-0 rounded-[2px]"
                            style={{ backgroundColor: ws.color }}
                          />
                          <span className="flex-1 truncate font-medium">
                            {ws.name}
                          </span>
                          {isActive && (
                            <Check className="size-3.5 text-[var(--accent-primary)]" />
                          )}
                        </DropdownMenuItem>
                      );
                    })}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={openCreateWsModal}
                      className="gap-2 text-xs text-[var(--accent-primary)]"
                    >
                      <Plus className="size-3.5" />
                      New Workspace
                    </DropdownMenuItem>
                    {activeWorkspace && activeWorkspace.id !== 'ws-general' && (
                      <DropdownMenuItem
                        onClick={() => void deleteWorkspace(activeWorkspace.id)}
                        className="gap-2 text-xs text-destructive focus:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                        Delete “{activeWorkspace.name}”
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
          </div>

          {/* Section 2: THREADS (Expanded only) */}
          {!collapsed && (
            <>
              <div className="border-t border-[var(--border-hairline)]" />

              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Threads
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShowFilters((f) => !f)}
                      aria-label="Toggle thread search filters"
                      className={cn(
                        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors',
                        showFilters || activeFilterCount > 0
                          ? 'bg-[var(--accent-primary)]/12 text-[var(--accent-primary)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                      )}
                    >
                      <Filter className="size-2.5" />
                      {activeFilterCount > 0 ? activeFilterCount : ''}
                    </button>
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
                </div>

                {/* Full-Content Search Input */}
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search titles & messages..."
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
                    <kbd className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 py-0.2 font-mono text-[9px] tabular-nums text-[var(--text-muted)]">
                      {formatShortcut('F')}
                    </kbd>
                  )}
                </div>

                {/* Expandable Thread Search Filters */}
                <div
                  aria-hidden={!showFilters}
                  className={cn(
                    'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
                    showFilters
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'pointer-events-none grid-rows-[0fr] opacity-0'
                  )}
                >
                  <div className="overflow-hidden">
                    <div className="space-y-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-2 text-[11px]">
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          aria-label="Filter threads by model"
                          tabIndex={showFilters ? 0 : -1}
                          value={filterModel}
                          onChange={(e) => setFilterModel(e.target.value)}
                          className="h-6 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 text-[10px]"
                        >
                          <option value="all">All models</option>
                          {distinctThreadModels.map((mId) => (
                            <option key={mId} value={mId}>
                              {getModelById(mId, customModels)?.name ?? mId}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Filter threads by date"
                          tabIndex={showFilters ? 0 : -1}
                          value={filterDate}
                          onChange={(e) =>
                            setFilterDate(e.target.value as 'all' | 'today' | '7d')
                          }
                          className="h-6 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 text-[10px]"
                        >
                          <option value="all">Any date</option>
                          <option value="today">Last 24h</option>
                          <option value="7d">Last 7 days</option>
                        </select>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          tabIndex={showFilters ? 0 : -1}
                          onClick={() => setFilterHasAttachment((v) => !v)}
                          className={cn(
                            'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]',
                            filterHasAttachment
                              ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/12 text-[var(--accent-primary)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          )}
                        >
                          <Paperclip className="size-2.5" />
                          Attachment
                        </button>
                        <button
                          type="button"
                          tabIndex={showFilters ? 0 : -1}
                          onClick={() => setFilterHasArtifact((v) => !v)}
                          className={cn(
                            'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]',
                            filterHasArtifact
                              ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/12 text-[var(--accent-primary)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          )}
                        >
                          <FileCode2 className="size-2.5" />
                          Artifact
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {visibleThreads.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3 py-3.5 text-center">
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {searchQuery || activeFilterCount > 0
                        ? 'No matching threads'
                        : `No sessions in ${activeWorkspace?.name ?? 'Workspace'}`}
                    </p>
                    {searchQuery || activeFilterCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setFilterModel('all');
                          setFilterDate('all');
                          setFilterHasAttachment(false);
                          setFilterHasArtifact(false);
                        }}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                      >
                        Clear filters
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleNewThread}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-text)] hover:underline"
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
                        {pinnedThreads.map(renderThreadItem)}
                      </div>
                    )}

                    {groupedRecentBuckets.map((bucket) => (
                      <div key={bucket.label} className="space-y-0.5">
                        <div className="px-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          {bucket.label}
                        </div>
                        {bucket.items.map(renderThreadItem)}
                      </div>
                    ))}
                  </div>
                )}

                {/* Trash & Restore Drawer */}
                {(trashedThreads ?? []).length > 0 && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setTrashExpanded((v) => !v)}
                      className="flex w-full items-center justify-between rounded px-1 py-1 text-left font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <span className="flex items-center gap-1">
                        <Trash2 className="size-3" />
                        Trash ({trashedThreads.length})
                      </span>
                      <ChevronDown
                        className={cn(
                          'size-3 transition-transform',
                          !trashExpanded && '-rotate-90'
                        )}
                      />
                    </button>
                    <div
                      aria-hidden={!trashExpanded}
                      className={cn(
                        'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
                        trashExpanded
                          ? 'mt-1 grid-rows-[1fr] opacity-100'
                          : 'pointer-events-none grid-rows-[0fr] opacity-0'
                      )}
                    >
                      <div className="overflow-hidden">
                        <div className="space-y-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-1.5">
                          {trashedThreads.map((entry) => (
                            <div
                              key={entry.thread.id}
                              className="flex items-center justify-between gap-1 rounded px-1.5 py-1 text-[11px]"
                            >
                              <span className="truncate text-[var(--text-secondary)]">
                                {entry.thread.title}
                              </span>
                              <div className="flex shrink-0 items-center gap-0.5">
                                <button
                                  type="button"
                                  tabIndex={trashExpanded ? 0 : -1}
                                  onClick={() => restoreTrashedThread(entry.thread.id)}
                                  title="Restore thread"
                                  aria-label={`Restore ${entry.thread.title}`}
                                  className="rounded p-1 text-[var(--accent-primary)] hover:bg-[var(--bg-surface)]"
                                >
                                  <RotateCcw className="size-3" />
                                </button>
                                <button
                                  type="button"
                                  tabIndex={trashExpanded ? 0 : -1}
                                  onClick={() =>
                                    void permanentlyDeleteThread(entry.thread.id)
                                  }
                                  title="Delete permanently"
                                  aria-label={`Permanently delete ${entry.thread.title}`}
                                  className="rounded p-1 text-destructive hover:bg-[var(--bg-surface)]"
                                >
                                  <X className="size-3" />
                                </button>
                              </div>
                            </div>
                          ))}
                          <button
                            type="button"
                            tabIndex={trashExpanded ? 0 : -1}
                            onClick={emptyTrash}
                            className="w-full pt-0.5 text-center text-[10px] text-[var(--text-muted)] hover:text-destructive"
                          >
                            Empty Trash
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-[var(--border-hairline)]" />

              {/* Section 3: Collapsible PROMPT PRESETS */}
              <div>
                <div className="mb-1.5 flex items-center justify-between px-1">
                  <button
                    type="button"
                    onClick={() => setPresetsExpanded((v) => !v)}
                    aria-expanded={presetsExpanded}
                    className="flex flex-1 items-center justify-between text-left transition-colors hover:text-[var(--text-primary)]"
                  >
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Prompt Presets
                    </span>
                    <ChevronDown
                      className={cn(
                        'size-3.5 text-[var(--text-muted)] transition-transform duration-150',
                        !presetsExpanded && '-rotate-90'
                      )}
                    />
                  </button>
                  <Link
                    href="/settings?tab=general"
                    title="Manage Prompt Presets"
                    aria-label="Edit prompt presets in settings"
                    className="ml-1.5 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <Pencil className="size-3" />
                  </Link>
                </div>

                <div
                  aria-hidden={!presetsExpanded}
                  className={cn(
                    'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
                    presetsExpanded
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'pointer-events-none grid-rows-[0fr] opacity-0'
                  )}
                >
                  <div className="overflow-hidden">
                    <div className="space-y-1">
                      {(promptPresets ?? []).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          tabIndex={presetsExpanded ? 0 : -1}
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
                  </div>
                </div>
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
                  : 'min-h-[36px] gap-2.5 px-2.5 py-1.5',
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
                  : 'min-h-[36px] gap-2.5 px-2.5 py-1.5',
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

          <div className="flex items-center gap-1">
            <RailTooltip enabled={collapsed} label="Feature Tour">
              <button
                type="button"
                onClick={() => {
                  router.push('/workspace');
                  startFeatureTour(0);
                  onNavigate?.();
                }}
                title="Feature Tour"
                className={cn(
                  'flex items-center rounded-md text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]',
                  collapsed
                    ? 'mx-auto size-9 justify-center p-0'
                    : 'min-h-[36px] flex-1 gap-2.5 px-2.5 py-1.5'
                )}
              >
                <HelpCircle className="size-4 shrink-0" strokeWidth={1.75} />
                {!collapsed && <span>Feature Tour</span>}
              </button>
            </RailTooltip>

            {!collapsed && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={() => setShortcutsModalOpen(true)}
                      aria-label="Keyboard shortcuts"
                      title="Keyboard shortcuts (?)"
                      className="flex min-h-[36px] items-center gap-1 rounded-md px-2 text-xs text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      <Keyboard className="size-3.5" />
                      <kbd className="font-mono text-[10px]">?</kbd>
                    </button>
                  }
                />
                <TooltipContent side="right">Keyboard shortcuts (?)</TooltipContent>
              </Tooltip>
            )}
          </div>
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
                          'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-md z-40',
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
                        Sync threads &amp; keys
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

      {/* Parameterized Prompt Variables Modal */}
      <PresetVariablesModal
        preset={variableModalPreset}
        onApply={applyResolvedPreset}
        onClose={() => setVariableModalPreset(null)}
      />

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
              <label htmlFor="workspace-name-input" className="text-xs font-medium">
                Workspace Name
              </label>
              <Input
                id="workspace-name-input"
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                placeholder="e.g., Systems Architecture"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium">
                Geometric Color Swatch
              </span>
              <div className="flex items-center gap-2" role="group" aria-label="Workspace color">
                {WORKSPACE_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-pressed={wsColor === color}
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
              <label htmlFor="workspace-system-prompt" className="text-xs font-medium">
                Workspace System Prompt (optional)
              </label>
              <Textarea
                id="workspace-system-prompt"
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
              className="disabled:pointer-events-none disabled:cursor-not-allowed disabled:border disabled:border-[var(--border-hairline)] disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-muted)] disabled:opacity-45 disabled:shadow-none"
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
              'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-2xl z-40',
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
  const {
    isLeftRailCollapsed,
    leftRailWidthPx,
    isMobileRailOpen,
    setMobileRailOpen,
    setLeftRailWidthPx,
  } = useWorkspaceStore(
    useShallow((s) => ({
      isLeftRailCollapsed: s.isLeftRailCollapsed,
      leftRailWidthPx: s.leftRailWidthPx,
      isMobileRailOpen: s.isMobileRailOpen,
      setMobileRailOpen: s.setMobileRailOpen,
      setLeftRailWidthPx: s.setLeftRailWidthPx,
    }))
  );
  const isCompactViewport = useMediaQuery('(max-width: 1023px)');
  const [isResizing, setIsResizing] = useState(false);

  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsResizing(true);
      const startX = e.clientX;
      const startWidth = leftRailWidthPx || 264;

      const onMove = (ev: PointerEvent) => {
        setLeftRailWidthPx(startWidth + (ev.clientX - startX));
      };
      const onUp = () => {
        setIsResizing(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [leftRailWidthPx, setLeftRailWidthPx]
  );

  return (
    <>
      {/* Desktop Collapsible & Resizable Rail */}
      <aside
        aria-label="Workspace navigation"
        style={
          isLeftRailCollapsed
            ? undefined
            : { width: `${leftRailWidthPx || 264}px` }
        }
        className={cn(
          'relative hidden h-full shrink-0 border-r border-[var(--border-hairline)] lg:block',
          isResizing
            ? 'transition-none'
            : 'transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          isLeftRailCollapsed && 'w-[60px]'
        )}
      >
        <RailContent collapsed={isLeftRailCollapsed} />
        {!isLeftRailCollapsed && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuemin={220}
            aria-valuemax={380}
            aria-valuenow={leftRailWidthPx || 264}
            onPointerDown={handleResizePointerDown}
            onKeyDown={(e) => {
              const cur = leftRailWidthPx || 264;
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                setLeftRailWidthPx(Math.min(380, cur + 16));
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setLeftRailWidthPx(Math.max(220, cur - 16));
              }
            }}
            className="absolute top-0 -right-1 bottom-0 z-20 w-2 cursor-col-resize transition-colors hover:bg-[var(--accent-primary)]/35 focus-visible:bg-[var(--accent-primary)]/45"
          />
        )}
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
