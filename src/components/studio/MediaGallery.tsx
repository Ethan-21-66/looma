'use client';

import { Film, ImageIcon, Layers, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export function MediaGallery() {
  const { studioItems, openOrCreateArtifact } = useWorkspaceStore();

  if (studioItems.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/40 p-10 text-center">
        <ImageIcon className="mb-2 size-6 text-muted-foreground" />
        <h2 className="text-sm font-semibold">No media generated yet</h2>
        <p className="mt-1 max-w-sm text-xs text-muted-foreground">
          Enter a prompt above to generate images or videos via Kling AI and
          send them directly to the Living Canvas.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {studioItems.map((item) => (
        <article
          key={item.taskId}
          className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs"
        >
          <div className="relative aspect-video bg-muted/40">
            {item.mediaUrl ? (
              item.mediaType === 'video' &&
              !item.mediaUrl.startsWith('data:image/svg+xml') ? (
                <video
                  src={item.mediaUrl}
                  controls
                  className="h-full w-full object-cover"
                />
              ) : (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.mediaUrl}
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
          </div>

          <div className="flex flex-1 flex-col justify-between gap-3 p-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <Badge variant="secondary" className="gap-1 text-[10px]">
                  {item.mediaType === 'video' ? (
                    <Film className="size-3" />
                  ) : (
                    <ImageIcon className="size-3" />
                  )}
                  {item.mediaType.toUpperCase()} · {item.aspectRatio}
                </Badge>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {item.status}
                </Badge>
              </div>
              <p className="line-clamp-2 text-xs text-foreground/90">
                {item.prompt}
              </p>
            </div>

            {item.mediaUrl && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  openOrCreateArtifact({
                    title: item.prompt.slice(0, 48) || 'Studio Asset',
                    artifactType: item.mediaType,
                    mediaUrl: item.mediaUrl!,
                    promptNote: `Sent from Kling Studio (${item.aspectRatio})`,
                  });
                  toast.success('Opened asset in Living Canvas');
                }}
                className="w-full gap-1.5 text-xs"
              >
                <Layers className="size-3.5 text-primary" />
                Send to Canvas
              </Button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
