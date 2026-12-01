'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  Cpu,
  Globe,
  Layers,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export interface TourSlide {
  id: string;
  targetSelector: string;
  title: string;
  badge: string;
  description: string;
}

export const TOUR_SLIDES: TourSlide[] = [
  {
    id: 'model-picker',
    targetSelector: '[data-tour="model-picker"]',
    title: 'Multi-Model Routing & Smart Auto-Route',
    badge: '1 / 5 · Routing',
    description:
      'Switch seamlessly between Auto-Route, Gemini 4 Hydrogen, Gemini 4 Neon, Gemini 3.8 Flash, Claude Sonnet 4, GPT-4o, OpenRouter, or custom endpoints mid-thread while preserving context.',
  },
  {
    id: 'mode-toggle',
    targetSelector: '[data-tour="mode-toggle"]',
    title: 'Split Compare Arena & Synthesis',
    badge: '2 / 5 · Compare',
    description:
      'Benchmark 2–3 models side by side in parallel columns and merge the strongest insights into one unified answer with 1-click Synthesis.',
  },
  {
    id: 'canvas-toggle',
    targetSelector: '[data-tour="canvas-toggle"]',
    title: 'Living Canvas & Version History',
    badge: '3 / 5 · Canvas',
    description:
      'Code blocks, HTML widgets, Markdown briefs, and Mermaid diagrams auto-open here with a sandboxed preview, inline AI refine, and 1-click Google Docs export.',
  },
  {
    id: 'composer',
    targetSelector: '[data-tour="composer"]',
    title: 'Multimodal Composer, Search & Dictation',
    badge: '4 / 5 · Composer',
    description:
      'Drop images or 25 MB documents for vision & pgvector RAG, toggle live Tavily web citations, dictate with Web Speech API, or type / for power commands.',
  },
  {
    id: 'usage-hud',
    targetSelector: '[data-tour="usage-hud"]',
    title: 'Workspaces, Token HUD & BYOK Vault',
    badge: '5 / 5 · Control',
    description:
      'Track live session tokens, context saturation, and cost per model, filter threads across custom Workspaces, and store AES-256-GCM encrypted keys in Settings.',
  },
];

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function FeatureTour() {
  const router = useRouter();
  const {
    isTourOpen,
    tourStep,
    setTourStep,
    completeFeatureTour,
    setActiveModel,
    setMode,
    setCanvasOpen,
    setTavilyEnabled,
  } = useWorkspaceStore();

  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);

  const slide =
    TOUR_SLIDES[Math.min(Math.max(0, tourStep), TOUR_SLIDES.length - 1)];

  const measureTarget = useCallback(() => {
    if (!isTourOpen || typeof document === 'undefined') {
      setTargetRect(null);
      return;
    }
    const el = document.querySelector(slide.targetSelector);
    if (!el) {
      setTargetRect(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      setTargetRect(null);
      return;
    }
    setTargetRect({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    });
  }, [isTourOpen, slide.targetSelector]);

  useEffect(() => {
    if (!isTourOpen) return;
    const raf = requestAnimationFrame(() => measureTarget());
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [isTourOpen, measureTarget]);

  useEffect(() => {
    if (!isTourOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        completeFeatureTour();
      } else if (e.key === 'ArrowRight') {
        if (tourStep >= TOUR_SLIDES.length - 1) {
          completeFeatureTour();
        } else {
          setTourStep(tourStep + 1);
        }
      } else if (e.key === 'ArrowLeft') {
        setTourStep(Math.max(0, tourStep - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [completeFeatureTour, isTourOpen, setTourStep, tourStep]);

  if (!isTourOpen) return null;

  const isFirst = tourStep === 0;
  const isLast = tourStep === TOUR_SLIDES.length - 1;

  const pad = 6;
  const cutout = targetRect
    ? {
        top: Math.max(0, targetRect.top - pad),
        left: Math.max(0, targetRect.left - pad),
        width: targetRect.width + pad * 2,
        height: targetRect.height + pad * 2,
      }
    : null;

  let cardStyle: React.CSSProperties | undefined;
  if (cutout && typeof window !== 'undefined') {
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const placeAbove = cutout.top > viewportHeight * 0.55;
    const top = placeAbove
      ? Math.max(16, cutout.top - 245)
      : Math.min(viewportHeight - 250, cutout.top + cutout.height + 14);
    const left = Math.min(
      Math.max(16, cutout.left + cutout.width / 2 - 190),
      Math.max(16, viewportWidth - 396)
    );
    cardStyle = { top, left };
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Looma Interactive Feature Tour"
      className="pointer-events-none fixed inset-0 z-50"
    >
      {/* 4-Panel Surrounding Overlay: 35% dim outside targetRect, ZERO tint & ZERO blur inside targetRect */}
      {cutout ? (
        <>
          <div
            data-testid="tour-scrim-top"
            className="pointer-events-auto fixed top-0 right-0 left-0 bg-[#090B10]/35 transition-all duration-200"
            style={{ height: cutout.top }}
            onClick={completeFeatureTour}
          />
          <div
            data-testid="tour-scrim-bottom"
            className="pointer-events-auto fixed right-0 bottom-0 left-0 bg-[#090B10]/35 transition-all duration-200"
            style={{ top: cutout.top + cutout.height }}
            onClick={completeFeatureTour}
          />
          <div
            data-testid="tour-scrim-left"
            className="pointer-events-auto fixed left-0 bg-[#090B10]/35 transition-all duration-200"
            style={{
              top: cutout.top,
              width: cutout.left,
              height: cutout.height,
            }}
            onClick={completeFeatureTour}
          />
          <div
            data-testid="tour-scrim-right"
            className="pointer-events-auto fixed right-0 bg-[#090B10]/35 transition-all duration-200"
            style={{
              top: cutout.top,
              left: cutout.left + cutout.width,
              height: cutout.height,
            }}
            onClick={completeFeatureTour}
          />

          {/* Crisp Animated Highlight Border tightly framing unblurred target */}
          <div
            aria-hidden="true"
            data-testid="tour-spotlight-ring"
            className="pointer-events-none fixed z-50 rounded-xl border-2 border-primary shadow-[0_0_0_2px_rgba(99,102,241,0.35),0_0_24px_rgba(99,102,241,0.45)] transition-all duration-200"
            style={{
              top: cutout.top,
              left: cutout.left,
              width: cutout.width,
              height: cutout.height,
            }}
          />
        </>
      ) : (
        <div
          data-testid="tour-scrim"
          className="pointer-events-auto fixed inset-0 bg-[#090B10]/35 transition-opacity"
          onClick={completeFeatureTour}
        />
      )}

      {/* Spotlight Card */}
      <div
        style={cardStyle}
        className={cn(
          'pointer-events-auto fixed z-[55] w-[min(380px,calc(100vw-2rem))] rounded-2xl border border-border bg-card/95 p-4 text-card-foreground shadow-2xl backdrop-blur-xl transition-all duration-200',
          !cardStyle && 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
        )}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <Badge variant="secondary" className="gap-1 text-[10px]">
            <Sparkles className="size-3 text-primary" />
            {slide.badge}
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={completeFeatureTour}
            aria-label="Skip Tour"
          >
            <X className="size-3.5" />
          </Button>
        </div>

        <h3 className="text-sm font-semibold">{slide.title}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          {slide.description}
        </p>

        {/* Live interactive control per slide */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {slide.id === 'model-picker' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setActiveModel('auto')}
              className="h-7 gap-1.5 text-xs"
            >
              <Sparkles className="size-3 text-primary" />
              Try Auto-Route
            </Button>
          )}
          {slide.id === 'mode-toggle' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMode('compare')}
              className="h-7 gap-1.5 text-xs"
            >
              <Columns2 className="size-3 text-primary" />
              Preview Compare Mode
            </Button>
          )}
          {slide.id === 'canvas-toggle' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCanvasOpen(true)}
              className="h-7 gap-1.5 text-xs"
            >
              <Layers className="size-3 text-primary" />
              Open Living Canvas
            </Button>
          )}
          {slide.id === 'composer' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTavilyEnabled(true)}
              className="h-7 gap-1.5 text-xs"
            >
              <Globe className="size-3 text-primary" />
              Enable Web Search
            </Button>
          )}
          {slide.id === 'usage-hud' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                completeFeatureTour();
                router.push('/settings');
              }}
              className="h-7 gap-1.5 text-xs"
            >
              <Settings className="size-3 text-primary" />
              Open Settings Vault
            </Button>
          )}
        </div>

        {/* Step Dots + Controls */}
        <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
          <div className="flex items-center gap-1.5">
            {TOUR_SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Go to slide ${idx + 1}`}
                onClick={() => setTourStep(idx)}
                className={cn(
                  'h-1.5 rounded-full transition-all',
                  idx === tourStep
                    ? 'w-5 bg-primary'
                    : 'w-1.5 bg-muted-foreground/35 hover:bg-muted-foreground/60'
                )}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={completeFeatureTour}
              className="h-7 px-2 text-xs text-muted-foreground"
            >
              Skip Tour
            </Button>
            {!isFirst && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setTourStep(tourStep - 1)}
                className="h-7 gap-1 px-2 text-xs"
              >
                <ArrowLeft className="size-3" />
                Back
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (isLast) {
                  completeFeatureTour();
                } else {
                  setTourStep(tourStep + 1);
                }
              }}
              className="h-7 gap-1 px-2.5 text-xs"
            >
              {isLast ? (
                <>
                  <Cpu className="size-3" />
                  Finish Tour
                </>
              ) : (
                <>
                  Next
                  <ArrowRight className="size-3" />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
