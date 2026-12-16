'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Download,
  Eye,
  Film,
  ImageIcon,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  MessageSquare,
  RotateCcw,
  Search,
  Star,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  type StudioMediaItem,
  useWorkspaceStore,
} from '@/stores/useWorkspaceStore';

type TypeFilter = 'all' | 'image' | 'video';
type DateFilter = 'all' | 'today' | 'week';

export function MediaGallery() {
  const {
    studioItems,
    activeThreadId,
    openOrCreateArtifact,
    toggleFavoriteStudioItem,
    reuseStudioSettings,
    setDraft,
    setMode,
  } = useWorkspaceStore(
    useShallow((s) => ({
      studioItems: s.studioItems,
      activeThreadId: s.activeThreadId,
      openOrCreateArtifact: s.openOrCreateArtifact,
      toggleFavoriteStudioItem: s.toggleFavoriteStudioItem,
      reuseStudioSettings: s.reuseStudioSettings,
      setDraft: s.setDraft,
      setMode: s.setMode,
    }))
  );

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [inspectedItem, setInspectedItem] = useState<StudioMediaItem | null>(
    null
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const nowMs = Date.parse(
      studioItems[0]?.createdAt ?? '2026-12-04T00:00:00.000Z'
    );

    return studioItems.filter((item) => {
      if (typeFilter !== 'all' && item.mediaType !== typeFilter) return false;
      if (favoritesOnly && !item.isFavorite) return false;
      if (dateFilter !== 'all' && item.createdAt) {
        const createdMs = Date.parse(item.createdAt);
        if (Number.isFinite(createdMs) && Number.isFinite(nowMs)) {
          const ageHours = (nowMs - createdMs) / 3_600_000;
          if (dateFilter === 'today' && ageHours > 24) return false;
          if (dateFilter === 'week' && ageHours > 168) return false;
        }
      }
      if (!q) return true;
      return (
        item.prompt.toLowerCase().includes(q) ||
        (item.modelVersion ?? '').toLowerCase().includes(q) ||
        (item.stylePreset ?? '').toLowerCase().includes(q)
      );
    });
  }, [studioItems, searchQuery, typeFilter, dateFilter, favoritesOnly]);

  const handleDownloadAsset = (item: StudioMediaItem) => {
    const url = item.mediaUrls?.[0] ?? item.mediaUrl;
    if (!url) return;
    const link = document.createElement('a');
    link.href = url;
    const ext = item.mediaType === 'video' && !url.startsWith('data:image/svg')
      ? 'mp4'
      : url.startsWith('data:image/svg')
        ? 'svg'
        : 'png';
    link.download = `kling-${item.taskId.slice(0, 8)}.${ext}`;
    link.click();
    toast.success('Downloading studio asset');
  };

  const handleSendToChat = (item: StudioMediaItem) => {
    const targetKey = activeThreadId ?? 'new';
    setDraft(
      targetKey,
      `Use this ${item.mediaType} asset concept (${item.aspectRatio}): "${item.prompt}"`
    );
    setMode('chat');
    toast.success('Inserted asset prompt into Chat composer');
  };

  if (studioItems.length === 0) {
    return (
      <div className="space-y-4 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
        <div className="mx-auto max-w-lg text-center">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-muted)]">
            RENDER GALLERY · EMPTY
          </p>
          <h2 className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
            Start with a prompt above or load a preset.
          </h2>
        </div>

        <div className="grid gap-2.5 text-left text-xs sm:grid-cols-2">
          <button
            type="button"
            onClick={() =>
              reuseStudioSettings({
                taskId: 'guide-img',
                mediaType: 'image',
                prompt:
                  'Architectural brutalist concrete studio bathed in late afternoon amber sunlight, medium format photo',
                aspectRatio: '16:9',
                modelVersion: 'kling-v3',
                stylePreset: 'photoreal',
                resolution: '4k',
                status: 'submitted',
                source: 'mock',
                createdAt: '',
              })
            }
            className="min-h-[44px] rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 text-left transition-colors hover:border-[var(--border-strong)]"
          >
            <div className="font-semibold text-[var(--text-primary)]">
              Load Text-to-Image Preset
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              4K photoreal architectural interior in 16:9
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              reuseStudioSettings({
                taskId: 'guide-vid',
                mediaType: 'video',
                prompt:
                  'Slow cinematic drone orbit around a misty alpine glass observatory at dawn',
                aspectRatio: '21:9',
                modelVersion: 'kling-v2-master',
                stylePreset: 'cinematic',
                duration: '5',
                cameraMotion: 'orbit',
                resolution: '1080p',
                status: 'submitted',
                source: 'mock',
                createdAt: '',
              })
            }
            className="min-h-[44px] rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 text-left transition-colors hover:border-[var(--border-strong)]"
          >
            <div className="font-semibold text-[var(--text-primary)]">
              Load Image-to-Video Preset
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              Orbit tracking shot in 21:9 cinema crop
            </p>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Gallery Search, Filters & View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card/70 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-52">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search renders..."
              aria-label="Search studio gallery"
              className="h-8 pl-8 text-xs"
            />
          </div>

          <div className="flex items-center rounded-md border border-border bg-background p-0.5 text-[11px]">
            {(['all', 'image', 'video'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={cn(
                  'rounded px-2 py-0.5 capitalize transition-colors',
                  typeFilter === t
                    ? 'bg-muted font-semibold text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t === 'all' ? 'All' : t === 'image' ? 'Images' : 'Videos'}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter renders by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as DateFilter)}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs"
          >
            <option value="all">All dates</option>
            <option value="today">Today</option>
            <option value="week">Last 7 days</option>
          </select>

          <button
            type="button"
            onClick={() => setFavoritesOnly((v) => !v)}
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors',
              favoritesOnly
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            )}
          >
            <Star
              className={cn(
                'size-3.5',
                favoritesOnly && 'fill-amber-500 text-amber-500'
              )}
            />
            Favorites
          </button>
        </div>

        <div className="flex items-center rounded-md border border-border bg-background p-0.5">
          <button
            type="button"
            aria-label="Grid view"
            onClick={() => setViewMode('grid')}
            className={cn(
              'rounded p-1.5',
              viewMode === 'grid'
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <LayoutGrid className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="List view"
            onClick={() => setViewMode('list')}
            className={cn(
              'rounded p-1.5',
              viewMode === 'list'
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <List className="size-3.5" />
          </button>
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
          No studio assets match your current filters.
        </div>
      ) : (
        <div
          className={cn(
            viewMode === 'grid' ? 'grid gap-4 sm:grid-cols-2' : 'space-y-3'
          )}
        >
          {filteredItems.map((item) => {
            const primaryUrl = item.mediaUrls?.[0] ?? item.mediaUrl;
            const outputCount = item.mediaUrls?.length ?? (primaryUrl ? 1 : 0);

            return (
              <article
                key={item.taskId}
                className={cn(
                  'overflow-hidden rounded-2xl border border-border bg-card shadow-xs',
                  viewMode === 'list' ? 'flex flex-col sm:flex-row' : 'flex flex-col'
                )}
              >
                <div
                  className={cn(
                    'relative bg-muted/40',
                    viewMode === 'list'
                      ? 'aspect-video shrink-0 sm:w-64'
                      : 'aspect-video'
                  )}
                >
                  {primaryUrl ? (
                    item.mediaType === 'video' &&
                    !primaryUrl.startsWith('data:image/svg+xml') ? (
                      <video
                        src={primaryUrl}
                        controls
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={primaryUrl}
                          alt={item.prompt}
                          className="h-full w-full object-cover"
                        />
                      </>
                    )
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="size-5 animate-spin text-primary" />
                      <span className="capitalize">{item.status}…</span>
                    </div>
                  )}

                  <button
                    type="button"
                    aria-label={
                      item.isFavorite
                        ? 'Remove studio asset from favorites'
                        : 'Favorite studio asset'
                    }
                    onClick={() => toggleFavoriteStudioItem(item.taskId)}
                    className="absolute top-2.5 right-2.5 flex size-7 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur-xs hover:bg-black/70"
                  >
                    <Star
                      className={cn(
                        'size-3.5',
                        item.isFavorite && 'fill-amber-400 text-amber-400'
                      )}
                    />
                  </button>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                      <Badge variant="secondary" className="gap-1 text-[10px]">
                        {item.mediaType === 'video' ? (
                          <Film className="size-3" />
                        ) : (
                          <ImageIcon className="size-3" />
                        )}
                        {item.mediaType.toUpperCase()} · {item.aspectRatio}
                        {item.resolution ? ` · ${item.resolution}` : ''}
                      </Badge>
                      <div className="flex items-center gap-1">
                        {outputCount > 1 && (
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px]"
                          >
                            {outputCount}×
                          </Badge>
                        )}
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px]"
                        >
                          {item.status}
                        </Badge>
                      </div>
                    </div>
                    <p className="line-clamp-2 text-xs text-foreground/90">
                      {item.prompt}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setInspectedItem(item)}
                      className="gap-1 text-[11px]"
                    >
                      <Eye className="size-3" />
                      Inspect
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        reuseStudioSettings(item);
                        toast.success('Loaded settings into Studio form');
                      }}
                      className="gap-1 text-[11px]"
                    >
                      <RotateCcw className="size-3" />
                      Reuse
                    </Button>

                    <Button
                      nativeButton={false}
                      variant="outline"
                      size="xs"
                      render={
                        <Link
                          href="/workspace"
                          onClick={() => handleSendToChat(item)}
                        />
                      }
                      className="gap-1 text-[11px]"
                    >
                      <MessageSquare className="size-3" />
                      Send to Chat
                    </Button>

                    {primaryUrl && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            openOrCreateArtifact({
                              title: item.prompt.slice(0, 48) || 'Studio Asset',
                              artifactType: item.mediaType,
                              mediaUrl: primaryUrl,
                              promptNote: `Sent from Kling Studio (${item.aspectRatio})`,
                            });
                            toast.success('Opened asset in Living Canvas');
                          }}
                          className="gap-1 text-[11px]"
                        >
                          <Layers className="size-3 text-primary" />
                          Send to Canvas
                        </Button>

                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => handleDownloadAsset(item)}
                          aria-label="Download asset"
                          className="ml-auto gap-1 text-[11px]"
                        >
                          <Download className="size-3" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Asset Detail Inspector */}
      <Dialog
        open={Boolean(inspectedItem)}
        onOpenChange={(open) => {
          if (!open) setInspectedItem(null);
        }}
      >
        <DialogContent className="max-w-lg bg-[var(--bg-surface)] opacity-100">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              Studio Asset Inspector
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--text-secondary)]">
              Prompt, generation settings, cost, and quick reuse actions.
            </DialogDescription>
          </DialogHeader>
          {inspectedItem && (
            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-3">
                <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Prompt
                </div>
                <p className="leading-relaxed text-[var(--text-primary)]">
                  {inspectedItem.prompt}
                </p>
                {inspectedItem.negativePrompt && (
                  <p className="mt-2 text-[11px] text-[var(--text-secondary)]">
                    <span className="font-mono uppercase text-[var(--text-muted)]">
                      Negative:
                    </span>{' '}
                    {inspectedItem.negativePrompt}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono text-[11px] sm:grid-cols-3">
                <div className="rounded-lg border border-[var(--border-hairline)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">Model</div>
                  <div>
                    {inspectedItem.modelVersion ??
                      (inspectedItem.mediaType === 'video'
                        ? 'kling-v2-master'
                        : 'kling-v3')}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-hairline)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">Ratio / Res</div>
                  <div>
                    {inspectedItem.aspectRatio} · {inspectedItem.resolution ?? '1080p'}
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-hairline)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">Est. Cost</div>
                  <div>
                    $
                    {(
                      (inspectedItem.mediaType === 'video' ? 0.14 : 0.035) *
                      (inspectedItem.count ?? 1)
                    ).toFixed(3)}
                  </div>
                </div>
                {inspectedItem.seed !== undefined && (
                  <div className="rounded-lg border border-[var(--border-hairline)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)]">Seed</div>
                    <div>{inspectedItem.seed}</div>
                  </div>
                )}
                {inspectedItem.stylePreset && inspectedItem.stylePreset !== 'none' && (
                  <div className="rounded-lg border border-[var(--border-hairline)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)]">Style</div>
                    <div>{inspectedItem.stylePreset}</div>
                  </div>
                )}
                {inspectedItem.cameraMotion && (
                  <div className="rounded-lg border border-[var(--border-hairline)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)]">Camera</div>
                    <div>{inspectedItem.cameraMotion}</div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    reuseStudioSettings(inspectedItem);
                    setInspectedItem(null);
                    toast.success('Loaded settings into Studio form');
                  }}
                  className="gap-1.5 text-xs"
                >
                  <RotateCcw className="size-3.5" />
                  Reuse Settings
                </Button>
                {(inspectedItem.mediaUrls?.[0] ?? inspectedItem.mediaUrl) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleDownloadAsset(inspectedItem)}
                    className="gap-1.5 text-xs"
                  >
                    <Download className="size-3.5" />
                    Download
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
