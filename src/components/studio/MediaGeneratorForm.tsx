'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dices,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import type {
  KlingCameraMotion,
  KlingModelVersion,
  KlingStylePreset,
  MediaGenerationTask,
  MediaResolution,
  MediaType,
} from '@/lib/ai/kling';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  type StudioReuseSettings,
  useWorkspaceStore,
} from '@/stores/useWorkspaceStore';

const ASPECT_RATIOS = ['16:9', '1:1', '9:16', '4:3', '21:9'] as const;
const IMAGE_MODEL_VERSIONS: KlingModelVersion[] = ['kling-v3', 'kling-v2-1'];
const VIDEO_MODEL_VERSIONS: KlingModelVersion[] = [
  'kling-v2-master',
  'kling-v2-1',
];
const STYLE_PRESETS: Array<{ value: KlingStylePreset; label: string }> = [
  { value: 'none', label: 'Default' },
  { value: 'cinematic', label: 'Cinematic' },
  { value: 'photoreal', label: 'Photoreal' },
  { value: 'editorial', label: 'Editorial' },
  { value: 'anime', label: 'Anime' },
  { value: '3d_render', label: '3D Render' },
];
const RESOLUTIONS: MediaResolution[] = ['720p', '1080p', '4k'];
const CAMERA_MOTIONS: Array<{ value: KlingCameraMotion; label: string }> = [
  { value: 'static', label: 'Static' },
  { value: 'pan_left', label: 'Pan Left' },
  { value: 'pan_right', label: 'Pan Right' },
  { value: 'tilt_up', label: 'Tilt Up' },
  { value: 'zoom_in', label: 'Zoom In' },
  { value: 'orbit', label: 'Orbit' },
];

function MediaGeneratorFormInner({
  initialDraft,
}: {
  initialDraft: StudioReuseSettings | null;
}) {
  const {
    studioItems,
    studioMode,
    demoPreviewMode,
    setDemoPreviewMode,
    upsertStudioItem,
    cancelStudioJob,
    consumeStudioReuseDraft,
  } = useWorkspaceStore(
    useShallow((s) => ({
      studioItems: s.studioItems,
      studioMode: s.studioMode,
      demoPreviewMode: s.demoPreviewMode,
      setDemoPreviewMode: s.setDemoPreviewMode,
      upsertStudioItem: s.upsertStudioItem,
      cancelStudioJob: s.cancelStudioJob,
      consumeStudioReuseDraft: s.consumeStudioReuseDraft,
    }))
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaType: MediaType = studioMode === 'i2v' ? 'video' : 'image';
  const [prompt, setPrompt] = useState(initialDraft?.prompt ?? '');
  const [negativePrompt, setNegativePrompt] = useState(
    initialDraft?.negativePrompt ?? ''
  );
  const [sourceImageUrl, setSourceImageUrl] = useState(
    initialDraft?.sourceImageUrl ?? ''
  );
  const [aspectRatio, setAspectRatio] = useState<
    (typeof ASPECT_RATIOS)[number]
  >(
    ASPECT_RATIOS.includes(
      initialDraft?.aspectRatio as (typeof ASPECT_RATIOS)[number]
    )
      ? (initialDraft!.aspectRatio as (typeof ASPECT_RATIOS)[number])
      : '16:9'
  );
  const availableModels =
    mediaType === 'video' ? VIDEO_MODEL_VERSIONS : IMAGE_MODEL_VERSIONS;
  const [modelVersion, setModelVersion] = useState<KlingModelVersion>(
    initialDraft?.modelVersion ??
      (mediaType === 'video' ? 'kling-v2-master' : 'kling-v3')
  );
  const effectiveModelVersion: KlingModelVersion = availableModels.includes(
    modelVersion
  )
    ? modelVersion
    : availableModels[0];
  const [count, setCount] = useState<number>(initialDraft?.count ?? 1);
  const [stylePreset, setStylePreset] = useState<KlingStylePreset>(
    initialDraft?.stylePreset ?? 'none'
  );
  const [resolution, setResolution] = useState<MediaResolution>(
    initialDraft?.resolution ?? '1080p'
  );
  const [duration, setDuration] = useState<'5' | '10'>(
    initialDraft?.duration ?? '5'
  );
  const [cameraMotion, setCameraMotion] = useState<KlingCameraMotion>(
    initialDraft?.cameraMotion ?? 'static'
  );
  const [seedText, setSeedText] = useState(
    typeof initialDraft?.seed === 'number' ? String(initialDraft.seed) : ''
  );
  const [showAdvanced, setShowAdvanced] = useState(Boolean(initialDraft));
  const [submitting, setSubmitting] = useState(false);

  const activePollIdsRef = useRef<Set<string>>(new Set());

  const pollUntilComplete = useCallback(async (jobId: string, expectedType: MediaType) => {
    if (activePollIdsRef.current.has(jobId)) return;
    activePollIdsRef.current.add(jobId);
    try {
      // Exponential backoff up to ~4 minutes for real Kling video renders
      for (let attempt = 0; attempt < 60; attempt += 1) {
        const storeTask = useWorkspaceStore
          .getState()
          .studioItems.find((i) => i.taskId === jobId);
        if (
          storeTask?.status === 'cancelled' ||
          storeTask?.status === 'succeed' ||
          storeTask?.status === 'failed'
        ) {
          break;
        }
        const delayMs = Math.min(5000, Math.round(700 * Math.pow(1.25, Math.min(attempt, 10))));
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        const res = await fetch(`/api/studio/jobs/${encodeURIComponent(jobId)}`);
        if (!res.ok) break;
        const data = (await res.json()) as {
          job?: {
            id: string;
            mode: 't2i' | 'i2v' | 'i2i';
            prompt: string;
            status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
            progress: number;
            result_url: string | null;
            error_message: string | null;
            created_at: string;
            settings: Record<string, unknown> | null;
          };
          task?: MediaGenerationTask;
        };
        if (!data.job) break;
        const cfg = (data.job.settings ?? {}) as Record<string, unknown>;
        const mappedStatus =
          data.job.status === 'done'
            ? 'succeed'
            : data.job.status === 'running'
              ? 'processing'
              : data.job.status === 'queued'
                ? 'submitted'
                : data.job.status;
        upsertStudioItem({
          ...(data.task ?? {}),
          taskId: data.job.id,
          mediaType:
            cfg.mediaType === 'video' || data.job.mode === 'i2v'
              ? 'video'
              : expectedType,
          prompt: data.job.prompt,
          aspectRatio:
            typeof cfg.aspectRatio === 'string' ? cfg.aspectRatio : '16:9',
          status: mappedStatus,
          progress: data.job.progress,
          etaSeconds: typeof cfg.etaSeconds === 'number' ? cfg.etaSeconds : 0,
          mediaUrl: data.job.result_url ?? data.task?.mediaUrl,
          mediaUrls: Array.isArray(cfg.mediaUrls)
            ? (cfg.mediaUrls as string[])
            : data.job.result_url
              ? [data.job.result_url]
              : data.task?.mediaUrls,
          source: cfg.source === 'live' ? 'live' : 'mock',
          createdAt: data.job.created_at,
          error: data.job.error_message ?? undefined,
        });
        if (
          mappedStatus === 'succeed' ||
          mappedStatus === 'failed' ||
          mappedStatus === 'cancelled'
        ) {
          break;
        }
      }
    } finally {
      activePollIdsRef.current.delete(jobId);
    }
  }, [upsertStudioItem]);

  useEffect(() => {
    const pending = useWorkspaceStore
      .getState()
      .studioItems.filter(
        (item) => item.status === 'submitted' || item.status === 'processing'
      );
    for (const item of pending) {
      void pollUntilComplete(item.taskId, item.mediaType);
    }
  }, [pollUntilComplete]);

  const launchGeneration = async (payload: {
    prompt: string;
    mediaType: MediaType;
    mode?: 't2i' | 'i2v' | 'i2i';
    aspectRatio: string;
    sourceImageUrl?: string;
    modelVersion: KlingModelVersion;
    count: number;
    negativePrompt?: string;
    seed?: number;
    stylePreset: KlingStylePreset;
    duration?: '5' | '10';
    resolution: MediaResolution;
    cameraMotion: KlingCameraMotion;
  }) => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/studio/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          mode:
            payload.mode ??
            (payload.mediaType === 'video'
              ? 'i2v'
              : payload.sourceImageUrl
                ? 'i2i'
                : studioMode),
          demoPreviewMode,
        }),
      });

      const data = (await res.json()) as {
        job?: { id: string; created_at: string; progress: number; status: string };
        task?: MediaGenerationTask;
        code?: string;
        error?: string;
      };
      if (!res.ok || !data.job || !data.task) {
        if (data.code === 'KEY_MISSING' || data.code === 'MISSING_API_KEY') {
          toast.error('Missing Kling API key', {
            description:
              'Add your Kling key in Settings or enable Demo Preview Mode.',
            action: {
              label: 'Enable Demo Preview',
              onClick: () => setDemoPreviewMode(true),
            },
          });
          return;
        }
        throw new Error(data.error || 'Failed to launch generation');
      }

      const queuedTask: MediaGenerationTask = {
        ...data.task,
        taskId: data.job.id,
        createdAt: data.job.created_at,
      };
      upsertStudioItem(queuedTask);
      consumeStudioReuseDraft();
      setPrompt('');
      toast.success(`Queued ${payload.mediaType} generation`);
      void pollUntilComplete(data.job.id, payload.mediaType);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    const parsedSeed = seedText.trim() ? Number(seedText.trim()) : undefined;
    await launchGeneration({
      prompt: trimmed,
      mediaType,
      aspectRatio,
      sourceImageUrl: sourceImageUrl.trim() || undefined,
      modelVersion: effectiveModelVersion,
      count,
      negativePrompt: negativePrompt.trim() || undefined,
      seed:
        typeof parsedSeed === 'number' && Number.isFinite(parsedSeed)
          ? Math.floor(parsedSeed)
          : undefined,
      stylePreset,
      duration: mediaType === 'video' ? duration : undefined,
      resolution,
      cameraMotion: mediaType === 'video' ? cameraMotion : 'static',
    });
  };

  const processReferenceImageFile = (file: File) => {
    if (file.name.toLowerCase().endsWith('.heic') || file.type === 'image/heic') {
      toast.error('HEIC images are not supported by Kling API. Please convert or upload a JPG, PNG, or WEBP image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new window.Image();
      img.onload = () => {
        const maxDim = 1024;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setSourceImageUrl(reader.result as string);
          toast.success(`Loaded reference image: ${file.name}`);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        setSourceImageUrl(compressed);
        toast.success(`Loaded & optimized reference image: ${file.name}`);
      };
      img.onerror = () => {
        toast.error('Unsupported image format. Please use JPG, PNG, or WEBP.');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const handleReferenceFileChange = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processReferenceImageFile(file);
    e.target.value = '';
  };

  const handleDropReference = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    processReferenceImageFile(file);
  };

  const activeOrRecentQueue = studioItems.filter(
    (item) =>
      item.status === 'submitted' ||
      item.status === 'processing' ||
      item.status === 'failed' ||
      item.status === 'cancelled'
  );

  const isGenerateDisabled = submitting || !prompt.trim();

  return (
    <div className="space-y-4">
      <section
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDropReference}
        className="@container/studio space-y-4 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
      >
        {/* Aspect Ratios (pipeline mode switched once cleanly in StudioHeader) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--text-muted)]">
            {studioMode === 'i2v'
              ? 'Image to Video · Frame Controls'
              : studioMode === 'i2i'
                ? 'Image to Image · Reference Transform'
                : 'Text to Image · Frame Controls'}
          </span>

          <div
            role="group"
            aria-label="Aspect ratio selector"
            className="flex flex-wrap items-center gap-1"
          >
            {ASPECT_RATIOS.map((ratio) => {
              const selected = aspectRatio === ratio;
              return (
                <button
                  key={ratio}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setAspectRatio(ratio)}
                  className={cn(
                    'min-h-[36px] rounded-md border px-2.5 py-1 font-mono text-[11px] tabular-nums transition-colors sm:min-h-[30px]',
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/12 font-semibold text-[var(--accent-text)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {ratio}
                </button>
              );
            })}
          </div>
        </div>

        {/* Model Version, Style, Outputs, Resolution */}
        <div className="grid grid-cols-2 gap-2.5 @[520px]/studio:grid-cols-4">
          <label className="space-y-1 text-[11px]">
            <span className="font-mono uppercase tracking-wider text-muted-foreground">
              Model
            </span>
            <select
              aria-label="Kling model version"
              value={effectiveModelVersion}
              onChange={(e) =>
                setModelVersion(e.target.value as KlingModelVersion)
              }
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
            >
              {availableModels.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="font-mono uppercase tracking-wider text-muted-foreground">
              Style Preset
            </span>
            <select
              aria-label="Style preset"
              value={stylePreset}
              onChange={(e) =>
                setStylePreset(e.target.value as KlingStylePreset)
              }
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
            >
              {STYLE_PRESETS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="font-mono uppercase tracking-wider text-muted-foreground">
              Resolution
            </span>
            <select
              aria-label="Output resolution"
              value={resolution}
              onChange={(e) =>
                setResolution(e.target.value as MediaResolution)
              }
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
            >
              {RESOLUTIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="font-mono uppercase tracking-wider text-muted-foreground">
              Outputs
            </span>
            <select
              aria-label="Number of outputs"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'output' : 'outputs'}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Video-specific Controls */}
        {mediaType === 'video' && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Duration:
              </span>
              {(['5', '10'] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={duration === sec}
                  onClick={() => setDuration(sec)}
                  className={cn(
                    'min-h-[36px] rounded-md border px-2.5 py-1 font-mono text-[11px] tabular-nums transition-colors sm:min-h-[30px]',
                    duration === sec
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/12 font-semibold text-[var(--accent-text)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {sec}s
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-xs">
              <span className="shrink-0 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Camera:
              </span>
              <select
                aria-label="Camera motion"
                value={cameraMotion}
                onChange={(e) =>
                  setCameraMotion(e.target.value as KlingCameraMotion)
                }
                className="h-8 flex-1 rounded-md border border-border bg-background px-2 text-xs"
              >
                {CAMERA_MOTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {/* Reference Image Upload / URL */}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={sourceImageUrl}
            onChange={(e) => setSourceImageUrl(e.target.value)}
            placeholder="Optional reference image URL or upload file (Img2Img / Img2Video)..."
            aria-label="Source image URL"
            className="h-8 flex-1 text-xs"
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleReferenceFileChange}
            className="hidden"
            aria-label="Upload reference image file"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            className="h-8 gap-1.5 text-xs"
          >
            <Upload className="size-3.5" />
            Upload Ref
          </Button>
          {sourceImageUrl && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setSourceImageUrl('')}
                    aria-label="Clear reference image"
                    title="Clear reference image"
                  >
                    <X className="size-3.5" />
                  </Button>
                }
              />
              <TooltipContent side="top">Clear reference image</TooltipContent>
            </Tooltip>
          )}
        </div>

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

        {/* Negative Prompt & Seed (Expandable) */}
        {showAdvanced && (
          <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-border bg-muted/30 p-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Negative Prompt
              </label>
              <Input
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                placeholder="blurry, distorted hands, watermark, low contrast..."
                aria-label="Negative prompt"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Seed
              </label>
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  value={seedText}
                  onChange={(e) => setSeedText(e.target.value)}
                  placeholder="Random"
                  aria-label="Generation seed"
                  className="h-8 font-mono text-xs"
                />
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label="Randomize seed"
                        title="Randomize seed"
                        onClick={() =>
                          setSeedText(
                            String(Math.floor(Math.random() * 999_999) + 1)
                          )
                        }
                      >
                        <Dices className="size-3.5" />
                      </Button>
                    }
                  />
                  <TooltipContent side="top">Randomize seed</TooltipContent>
                </Tooltip>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <SlidersHorizontal className="size-3.5" />
            <span>
              {showAdvanced
                ? 'Hide Negative Prompt & Seed'
                : 'Negative Prompt & Seed'}
            </span>
          </button>

          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  className={cn(
                    'inline-flex',
                    isGenerateDisabled && 'cursor-not-allowed'
                  )}
                >
                  <Button
                    type="button"
                    onClick={() => void handleGenerate()}
                    disabled={isGenerateDisabled}
                    aria-label={`Generate ${mediaType === 'image' ? 'Image' : 'Video'}`}
                    className="gap-2 bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)] disabled:pointer-events-none disabled:cursor-not-allowed disabled:border disabled:border-[var(--border-hairline)] disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-muted)] disabled:opacity-45 disabled:shadow-none"
                  >
                    {submitting ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Sparkles className="size-4" />
                    )}
                    <span>Generate {mediaType === 'image' ? 'Image' : 'Video'}</span>
                  </Button>
                </span>
              }
            />
            <TooltipContent side="top">
              {isGenerateDisabled
                ? 'Enter a creative prompt to generate media'
                : `Generate ${mediaType === 'image' ? 'image' : 'video'}`}
            </TooltipContent>
          </Tooltip>
        </div>
      </section>

      {/* Async Job Queue */}
      {activeOrRecentQueue.length > 0 && (
        <section
          aria-label="Generation job queue"
          className="space-y-2 rounded-2xl border border-border bg-card/80 p-4"
        >
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Render Queue ({activeOrRecentQueue.length})</span>
            <span className="font-mono text-[10px] text-muted-foreground">
              Async Kling pipeline
            </span>
          </div>
          <div className="space-y-2">
            {activeOrRecentQueue.map((job) => {
              const progress =
                job.progress ??
                (job.status === 'processing'
                  ? 55
                  : job.status === 'submitted'
                    ? 15
                    : 0);
              const isActive =
                job.status === 'submitted' || job.status === 'processing';
              return (
                <div
                  key={job.taskId}
                  className="rounded-xl border border-border bg-background/70 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {isActive && (
                        <Loader2 className="size-3.5 shrink-0 animate-spin text-[var(--accent-primary)]" />
                      )}
                      <span className="truncate font-medium">{job.prompt}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-muted-foreground capitalize">
                        {job.status}
                        {typeof job.etaSeconds === 'number' &&
                        job.etaSeconds > 0
                          ? ` · ~${job.etaSeconds}s`
                          : ''}
                      </span>
                      {isActive ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => void cancelStudioJob(job.taskId)}
                          className="h-6 px-2 text-[10px]"
                        >
                          Cancel
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            try {
                              const res = await fetch(
                                `/api/studio/jobs/${encodeURIComponent(job.taskId)}`,
                                {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({
                                    action: 'retry',
                                    demoPreviewMode,
                                  }),
                                }
                              );
                              if (res.ok) {
                                upsertStudioItem({
                                  ...job,
                                  status: 'submitted',
                                  progress: 12,
                                  error: undefined,
                                });
                                void pollUntilComplete(job.taskId, job.mediaType);
                                toast.success('Retrying studio job');
                                return;
                              }
                            } catch {
                              // Fallback below
                            }
                            void launchGeneration({
                              prompt: job.prompt,
                              mediaType: job.mediaType,
                              aspectRatio: job.aspectRatio,
                              sourceImageUrl: job.sourceImageUrl,
                              modelVersion:
                                job.modelVersion ??
                                (job.mediaType === 'video'
                                  ? 'kling-v2-master'
                                  : 'kling-v3'),
                              count: job.count ?? 1,
                              negativePrompt: job.negativePrompt,
                              seed: job.seed,
                              stylePreset: job.stylePreset ?? 'none',
                              duration: job.duration,
                              resolution: job.resolution ?? '1080p',
                              cameraMotion: job.cameraMotion ?? 'static',
                            });
                          }}
                          className="h-6 gap-1 px-2 text-[10px]"
                        >
                          <RefreshCw className="size-2.5" />
                          Retry
                        </Button>
                      )}
                    </div>
                  </div>
                  {isActive && (
                    <div
                      role="progressbar"
                      aria-label={`Render progress for ${job.prompt.slice(0, 40)}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, Math.max(8, progress))}
                      className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(8, progress))}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export function MediaGeneratorForm() {
  const studioReuseDraft = useWorkspaceStore((s) => s.studioReuseDraft);
  return (
    <MediaGeneratorFormInner
      key={studioReuseDraft?.draftKey ?? 'default'}
      initialDraft={studioReuseDraft}
    />
  );
}
