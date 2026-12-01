'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Briefcase,
  Check,
  Code2,
  Compass,
  Folder,
  FolderInput,
  HelpCircle,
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
  Terminal,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { getModelById } from '@/lib/ai/registry';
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
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { WorkspaceItem } from '@/types/ai';

const WORKSPACE_ICON_MAP = {
  folder: Folder,
  code: Code2,
  compass: Compass,
  briefcase: Briefcase,
  sparkles: Sparkles,
} as const;

const WORKSPACE_COLORS = [
  '#6366F1',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#0EA5E9',
];

const PROMPT_PRESETS = [
  { command: '/compare', label: 'Side-by-side critique' },
  { command: '/summarize', label: 'Executive brief' },
  { command: '/canvas', label: 'Interactive artifact' },
];

function WorkspaceIcon({
  iconName,
  color,
}: {
  iconName: string;
  color: string;
}) {
  const Icon =
    WORKSPACE_ICON_MAP[iconName as keyof typeof WORKSPACE_ICON_MAP] ?? Folder;
  return <Icon className="size-4 shrink-0" strokeWidth={1.75} style={{ color }} />;
}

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
    workspaces,
    activeWorkspaceId,
    activeThreadId,
    threads,
    customModels,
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

  const [threadSearch, setThreadSearch] = useState('');
  const [filterByWorkspace, setFilterByWorkspace] = useState(true);
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteThreadId, setConfirmDeleteThreadId] = useState<
    string | null
  >(null);

  // Workspace modal state
  const [wsModalOpen, setWsModalOpen] = useState(false);
  const [editingWs, setEditingWs] = useState<WorkspaceItem | null>(null);
  const [wsName, setWsName] = useState('');
  const [wsIcon, setWsIcon] = useState<string>('folder');
  const [wsColor, setWsColor] = useState<string>('#6366F1');
  const [wsSystemPrompt, setWsSystemPrompt] = useState('');

  const visibleThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    return [...threads]
      .filter((t) => !filterByWorkspace || t.workspaceId === activeWorkspaceId)
      .filter((t) => !q || t.title.toLowerCase().includes(q))
      .sort((a, b) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
          return a.isPinned ? -1 : 1;
        }
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [activeWorkspaceId, filterByWorkspace, threadSearch, threads]);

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

  const openCreateWsModal = () => {
    setEditingWs(null);
    setWsName('');
    setWsIcon('folder');
    setWsColor('#6366F1');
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
    if (!wsName.trim()) return;
    if (editingWs) {
      await updateWorkspace({
        id: editingWs.id,
        name: wsName.trim(),
        icon: wsIcon,
        color: wsColor,
        systemPrompt: wsSystemPrompt.trim() || null,
      });
    } else {
      await createWorkspace({
        name: wsName.trim(),
        icon: wsIcon,
        color: wsColor,
        systemPrompt: wsSystemPrompt.trim() || null,
      });
    }
    setWsModalOpen(false);
  };

  return (
    <div
      data-tour="left-rail"
      className="flex h-full flex-col bg-sidebar/85 text-sidebar-foreground backdrop-blur-xl"
    >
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
            <PanelLeftClose className="size-4" strokeWidth={1.75} />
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
            <Plus className="size-4" strokeWidth={1.75} />
          </Button>
        ) : (
          <Button
            variant="default"
            onClick={handleNewThread}
            className="w-full justify-start gap-2 font-medium shadow-xs"
          >
            <Plus className="size-4" strokeWidth={1.75} />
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
            <PanelLeftOpen className="size-4" strokeWidth={1.75} />
          </Button>
        )}
      </div>

      <ScrollArea className="flex-1 px-2">
        {/* Workspaces */}
        <div className="mb-4">
          {!collapsed && (
            <div className="flex items-center justify-between px-2 pb-1.5">
              <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Workspaces
              </span>
              <button
                type="button"
                onClick={openCreateWsModal}
                aria-label="New workspace"
                title="Create new workspace"
                className="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Plus className="size-3.5" strokeWidth={1.75} />
              </button>
            </div>
          )}
          <div className="space-y-0.5">
            {workspaces.map((ws) => {
              const isSelected = activeWorkspaceId === ws.id;
              return (
                <div
                  key={ws.id}
                  className={cn(
                    'group flex items-center gap-1 rounded-lg transition-colors',
                    isSelected
                      ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setActiveWorkspaceId(ws.id)}
                    title={ws.systemPrompt ? `${ws.name}: ${ws.systemPrompt}` : ws.name}
                    className={cn(
                      'flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-1.5 text-sm',
                      collapsed && 'justify-center px-0',
                      isSelected && 'font-medium'
                    )}
                  >
                    <WorkspaceIcon iconName={ws.icon} color={ws.color} />
                    {!collapsed && <span className="truncate">{ws.name}</span>}
                  </button>
                  {!collapsed && (
                    <div className="hidden shrink-0 items-center gap-0.5 pr-1 group-hover:flex">
                      <button
                        type="button"
                        onClick={() => openEditWsModal(ws)}
                        aria-label={`Edit ${ws.name}`}
                        className="rounded p-1 text-muted-foreground hover:bg-background/80 hover:text-foreground"
                      >
                        <Pencil className="size-3" />
                      </button>
                      {workspaces.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void deleteWorkspace(ws.id)}
                          aria-label={`Delete ${ws.name}`}
                          className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {!collapsed && (
          <>
            <Separator className="my-2 opacity-60" />

            {/* Thread Search + Recent Threads */}
            <div className="mb-4">
              <div className="mb-1.5 flex items-center justify-between px-2">
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Threads
                </span>
                <button
                  type="button"
                  onClick={() => setFilterByWorkspace((prev) => !prev)}
                  className="text-[10px] font-medium text-primary hover:underline"
                >
                  {filterByWorkspace ? 'Workspace only' : 'All workspaces'}
                </button>
              </div>

              <div className="relative mb-2 px-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={threadSearch}
                  onChange={(e) => setThreadSearch(e.target.value)}
                  placeholder="Search threads..."
                  className="h-7 bg-background/60 pl-7 text-xs"
                />
              </div>

              {visibleThreads.length === 0 ? (
                <p className="px-2 py-2 text-[11px] text-muted-foreground">
                  {threadSearch
                    ? 'No matching threads.'
                    : 'No threads in this workspace yet.'}
                </p>
              ) : (
                <div className="space-y-0.5">
                  {visibleThreads.map((thread) => {
                    const isActive =
                      activeThreadId === thread.id ||
                      pathname === `/c/${thread.id}`;
                    const modelLabel =
                      getModelById(thread.activeModel, customModels)?.name ??
                      thread.activeModel;

                    return (
                      <div
                        key={thread.id}
                        className={cn(
                          'group flex items-start justify-between gap-1 rounded-lg px-2 py-1.5 text-sm transition-colors',
                          isActive
                            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                            : 'text-foreground/85 hover:bg-muted/60'
                        )}
                      >
                        {renamingThreadId === thread.id ? (
                          <div className="flex flex-1 items-center gap-1">
                            <Input
                              autoFocus
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  void renameThread(thread.id, renameValue);
                                  setRenamingThreadId(null);
                                } else if (e.key === 'Escape') {
                                  setRenamingThreadId(null);
                                }
                              }}
                              className="h-7 text-xs"
                            />
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              onClick={() => {
                                void renameThread(thread.id, renameValue);
                                setRenamingThreadId(null);
                              }}
                            >
                              <Check className="size-3" />
                            </Button>
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              onClick={() => setRenamingThreadId(null)}
                            >
                              <X className="size-3" />
                            </Button>
                          </div>
                        ) : (
                          <>
                            <Link
                              href={`/c/${thread.id}`}
                              onClick={() => {
                                setActiveThreadId(thread.id);
                                onNavigate?.();
                              }}
                              className="flex min-w-0 flex-1 flex-col"
                            >
                              <span className="flex items-center gap-1.5 truncate text-xs font-medium">
                                {thread.isPinned ? (
                                  <Pin className="size-3 shrink-0 text-primary" />
                                ) : (
                                  <MessageSquare
                                    className="size-3 shrink-0 text-muted-foreground"
                                    strokeWidth={1.75}
                                  />
                                )}
                                <span className="truncate">{thread.title}</span>
                              </span>
                              <span className="pl-4.5 text-[10px] text-muted-foreground">
                                {modelLabel}
                              </span>
                            </Link>

                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label={`Thread actions for ${thread.title}`}
                                    className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                                  />
                                }
                              >
                                <MoreHorizontal className="size-3.5" />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48">
                                <DropdownMenuItem
                                  onClick={() =>
                                    void togglePinThread(thread.id)
                                  }
                                >
                                  {thread.isPinned ? (
                                    <PinOff className="size-3.5" />
                                  ) : (
                                    <Pin className="size-3.5" />
                                  )}
                                  <span>
                                    {thread.isPinned
                                      ? 'Unpin thread'
                                      : 'Pin thread'}
                                  </span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => {
                                    setRenamingThreadId(thread.id);
                                    setRenameValue(thread.title);
                                  }}
                                >
                                  <Pencil className="size-3.5" />
                                  <span>Rename</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuLabel className="text-[10px] text-muted-foreground">
                                  Move to Workspace
                                </DropdownMenuLabel>
                                {workspaces.map((ws) => (
                                  <DropdownMenuItem
                                    key={ws.id}
                                    onClick={() =>
                                      void moveThreadToWorkspace(
                                        thread.id,
                                        ws.id
                                      )
                                    }
                                  >
                                    <FolderInput className="size-3.5" />
                                    <span className="truncate">{ws.name}</span>
                                    {thread.workspaceId === ws.id && (
                                      <Check className="ml-auto size-3 text-primary" />
                                    )}
                                  </DropdownMenuItem>
                                ))}
                                <DropdownMenuSeparator />
                                {confirmDeleteThreadId === thread.id ? (
                                  <DropdownMenuItem
                                    onClick={() => {
                                      void deleteThread(thread.id);
                                      setConfirmDeleteThreadId(null);
                                      if (activeThreadId === thread.id) {
                                        router.push('/');
                                      }
                                    }}
                                    className="text-destructive focus:text-destructive"
                                  >
                                    <Trash2 className="size-3.5" />
                                    <span>Confirm delete</span>
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem
                                    onClick={(e) => {
                                      e.preventDefault();
                                      setConfirmDeleteThreadId(thread.id);
                                    }}
                                    className="text-destructive focus:text-destructive"
                                  >
                                    <Trash2 className="size-3.5" />
                                    <span>Delete thread</span>
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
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
                      <Terminal
                        className="size-3.5 shrink-0 text-primary"
                        strokeWidth={1.75}
                      />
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
      <div className="space-y-1 border-t border-sidebar-border p-2">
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
          <Video className="size-4 shrink-0" strokeWidth={1.75} />
          {!collapsed && <span>Media Studio</span>}
          {!collapsed && (
            <Sparkles
              className="ml-auto size-3.5 text-primary opacity-80"
              strokeWidth={1.75}
            />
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
          <Settings className="size-4 shrink-0" strokeWidth={1.75} />
          {!collapsed && <span>Settings & BYOK</span>}
        </Link>

        <button
          type="button"
          onClick={() => {
            router.push('/');
            startFeatureTour(0);
            onNavigate?.();
          }}
          title="Replay Feature Tour"
          className={cn(
            'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground',
            collapsed && 'justify-center px-0'
          )}
        >
          <HelpCircle className="size-4 shrink-0" strokeWidth={1.75} />
          {!collapsed && <span>Feature Tour</span>}
        </button>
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
          'hidden h-full shrink-0 border-r border-sidebar-border transition-[width] duration-200 lg:block',
          isLeftRailCollapsed ? 'w-[60px]' : 'w-[260px]'
        )}
      >
        <RailContent collapsed={isLeftRailCollapsed} />
      </aside>

      {/* Mobile Drawer */}
      {isCompactViewport && (
        <Sheet open={isMobileRailOpen} onOpenChange={setMobileRailOpen}>
          <SheetContent
            side="left"
            className="w-[280px] p-0"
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
