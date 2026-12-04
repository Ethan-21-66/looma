'use client';

import { useState } from 'react';
import { Film, ImageIcon, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { MediaGenerationTask, MediaType } from '@/lib/ai/kling';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const ASPECT_RATIOS = ['16:9', '1:1', '9:16'] as const;

export function MediaGeneratorForm() {
  const { upsertStudioItem } = useWorkspaceStore();
  const [mediaType, setMediaType] = useState<MediaType>('image');
  const [prompt, setPrompt] = useState('');
  const [sourceImageUrl, setSourceImageUrl] = useState('');
  const [aspectRatio, setAspectRatio] =
    useState<(typeof ASPECT_RATIOS)[number]>('16:9');
  const [submitting, setSubmitting] = useState(false);

  const pollUntilComplete = async (task: MediaGenerationTask) => {
    let current = task;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (current.status === 'succeed' || current.status === 'failed') {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 600));
      const res = await fetch(
        `/api/media?taskId=${encodeURIComponent(current.taskId)}&mediaType=${current.mediaType}`
      );
      if (!res.ok) break;
      const data = (await res.json()) as { task?: MediaGenerationTask };
      if (!data.task) break;
      current = data.task;
      upsertStudioItem(current);
    }
  };

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (!trimmed) return;

    setSubmitting(true);
    try {
      const res = await fetch('/api/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          mediaType,
          aspectRatio,
          sourceImageUrl:
            mediaType === 'video' ? sourceImageUrl.trim() : undefined,
        }),
      });

      const data = (await res.json()) as {
        task?: MediaGenerationTask;
        error?: string;
      };
      if (!res.ok || !data.task) {
        throw new Error(data.error || 'Failed to launch generation');
      }

      upsertStudioItem(data.task);
      setPrompt('');
      toast.success(`Started ${mediaType} generation`);
      void pollUntilComplete(data.task);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/50 p-0.5">
          <button
            type="button"
            onClick={() => setMediaType('image')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mediaType === 'image'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <ImageIcon className="size-3.5" />
            Text to Image
          </button>
          <button
            type="button"
            onClick={() => setMediaType('video')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mediaType === 'video'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Film className="size-3.5" />
            Image / Text to Video
          </button>
        </div>

        <div className="flex items-center gap-1">
          {ASPECT_RATIOS.map((ratio) => (
            <Button
              key={ratio}
              type="button"
              variant={aspectRatio === ratio ? 'secondary' : 'ghost'}
              size="xs"
              onClick={() => setAspectRatio(ratio)}
              className="font-mono text-[11px]"
            >
              {ratio}
            </Button>
          ))}
        </div>
      </div>

      {mediaType === 'video' && (
        <Input
          value={sourceImageUrl}
          onChange={(e) => setSourceImageUrl(e.target.value)}
          placeholder="Optional source image URL for Image-to-Video..."
          aria-label="Source image URL"
          className="text-xs"
        />
      )}

      <Textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder={
          mediaType === 'image'
            ? 'Describe the scene, lighting, lens, and composition...'
            : 'Describe camera motion, subject action, and cinematic atmosphere...'
        }
        rows={3}
        aria-label="Media generation prompt"
        className="text-sm"
      />

      <div className="flex justify-end">
        <Button
          type="button"
          onClick={() => void handleGenerate()}
          disabled={submitting || !prompt.trim()}
          aria-label={`Generate ${mediaType === 'image' ? 'Image' : 'Video'}`}
          className="gap-2 bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:pointer-events-none disabled:opacity-40"
        >
          {submitting ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Sparkles className="size-4" />
          )}
          <span>Generate {mediaType === 'image' ? 'Image' : 'Video'}</span>
        </Button>
      </div>
    </section>
  );
}
