'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  Cpu,
  Globe,
  Layers,
  Settings,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { LoomaMark } from './LoomaMark';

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
    badge: '01 / 05 · ROUTING',
    description:
      'Switch seamlessly between Auto-Route, Gemini 4 Hydrogen, Gemini 4 Neon, Gemini 3.8 Flash, Claude Sonnet 5.5, GPT-6.2 Sol, OpenRouter, or custom endpoints mid-thread while preserving context.',
  },
  {
    id: 'mode-toggle',
    targetSelector: '[data-tour="mode-toggle"]',
    title: 'Split Compare Arena & Synthesis',
    badge: '02 / 05 · COMPARE',
    description:
      'Benchmark 2–3 models side by side in parallel columns and merge the strongest insights into one unified answer with 1-click Synthesis.',
  },
  {
    id: 'canvas-toggle',
    targetSelector: '[data-tour="canvas-toggle"]',
    title: 'Living Canvas & Version History',
    badge: '03 / 05 · CANVAS',
    description:
      'Code blocks, HTML widgets, Markdown briefs, and Mermaid diagrams auto-open here with a sandboxed preview, inline AI refine, and 1-click Google Docs export.',
  },
  {
    id: 'composer',
    targetSelector: '[data-tour="composer"]',
    title: 'Multimodal Composer, Search & Dictation',
    badge: '04 / 05 · COMPOSER',
    description:
      'Drop images or 25 MB documents for vision & pgvector RAG, toggle live Tavily web citations, dictate with Web Speech API, or type / for power commands.',
  },
  {
    id: 'usage-hud',
    targetSelector: '[data-tour="usage-hud"]',
    title: 'Workspaces, Token HUD & BYOK Vault',
    badge: '05 / 05 · TELEMETRY',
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

function FeatureTourImpl() {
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
  } = useWorkspaceStore(
    useShallow((s) => ({
      isTourOpen: s.isTourOpen,
      tourStep: s.tourStep,
      setTourStep: s.setTourStep,
      completeFeatureTour: s.completeFeatureTour,
      setActiveModel: s.setActiveModel,
      setMode: s.setMode,
      setCanvasOpen: s.setCanvasOpen,
      setTavilyEnabled: s.setTavilyEnabled,
    }))
  );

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

  const dialogCardRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isTourOpen || typeof document === 'undefined') return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = requestAnimationFrame(() => {
      dialogCardRef.current?.focus();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        completeFeatureTour();
      } else if (e.key === 'Tab' && dialogCardRef.current) {
        const focusable = Array.from(
          dialogCardRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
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
    return () => {
      cancelAnimationFrame(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus?.();
    };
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
      ? Math.max(16, cutout.top - 252)
      : Math.min(viewportHeight - 256, cutout.top + cutout.height + 14);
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
      aria-labelledby="feature-tour-title"
      className="pointer-events-none fixed inset-0 z-[60]"
    >
      {/* 4-Panel Surrounding Overlay: 42% dim outside targetRect, ZERO blur inside or around */}
      {cutout ? (
        <>
          <div
            data-testid="tour-scrim-top"
            className="pointer-events-auto fixed top-0 right-0 left-0 bg-black/[0.42] transition-all duration-200"
            style={{ height: cutout.top }}
            onClick={completeFeatureTour}
          />
          <div
            data-testid="tour-scrim-bottom"
            className="pointer-events-auto fixed right-0 bottom-0 left-0 bg-black/[0.42] transition-all duration-200"
            style={{ top: cutout.top + cutout.height }}
            onClick={completeFeatureTour}
          />
          <div
            data-testid="tour-scrim-left"
            className="pointer-events-auto fixed left-0 bg-black/[0.42] transition-all duration-200"
            style={{
              top: cutout.top,
              width: cutout.left,
              height: cutout.height,
            }}
            onClick={completeFeatureTour}
          />
          <div
            data-testid="tour-scrim-right"
            className="pointer-events-auto fixed right-0 bg-black/[0.42] transition-all duration-200"
            style={{
              top: cutout.top,
              left: cutout.left + cutout.width,
              height: cutout.height,
            }}
            onClick={completeFeatureTour}
          />

          {/* Crisp 2px Signal Vermilion Corner-Accented Highlight Frame */}
          <div
            aria-hidden="true"
            data-testid="tour-spotlight-ring"
            className="pointer-events-none fixed z-[60] rounded-xl border-2 border-[var(--accent-primary)] transition-all duration-200"
            style={{
              top: cutout.top,
              left: cutout.left,
              width: cutout.width,
              height: cutout.height,
            }}
          >
            <span className="absolute -top-1 -left-1 size-2.5 border-t-2 border-l-2 border-[var(--accent-primary)]" />
            <span className="absolute -top-1 -right-1 size-2.5 border-t-2 border-r-2 border-[var(--accent-primary)]" />
            <span className="absolute -bottom-1 -left-1 size-2.5 border-b-2 border-l-2 border-[var(--accent-primary)]" />
            <span className="absolute -right-1 -bottom-1 size-2.5 border-r-2 border-b-2 border-[var(--accent-primary)]" />
          </div>
        </>
      ) : (
        <div
          data-testid="tour-scrim"
          className="pointer-events-auto fixed inset-0 bg-black/[0.42] transition-opacity"
          onClick={completeFeatureTour}
        />
      )}

      {/* Floating Editorial Spec Card */}
      <div
        ref={dialogCardRef}
        tabIndex={-1}
        aria-live="polite"
        style={cardStyle}
        className={cn(
          'pointer-events-auto fixed z-[60] w-[min(380px,calc(100vw-2rem))] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 text-[var(--text-primary)] opacity-100 shadow-[0_12px_32px_rgba(20,20,19,0.22)] outline-none transition-all duration-200 dark:shadow-[0_14px_36px_rgba(0,0,0,0.6)]',
          !cardStyle && 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
        )}
      >
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider tabular-nums text-[var(--accent-primary)]">
            {slide.badge}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={completeFeatureTour}
            aria-label="Skip Tour"
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="size-3.5" />
          </Button>
        </div>

        <h3
          id="feature-tour-title"
          className="text-sm font-semibold tracking-tight text-[var(--text-primary)]"
        >
          {slide.title}
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          {slide.description}
        </p>

        {/* Interactive Preview Action per Slide */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {slide.id === 'model-picker' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setActiveModel('auto')}
              className="h-7 gap-1.5 border-[var(--border-hairline)] text-xs"
            >
              <LoomaMark className="size-3 text-[var(--accent-primary)]" />
              Try Auto-Route
            </Button>
          )}
          {slide.id === 'mode-toggle' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMode('compare')}
              className="h-7 gap-1.5 border-[var(--border-hairline)] text-xs"
            >
              <Columns2 className="size-3 text-[var(--accent-primary)]" />
              Preview Compare Mode
            </Button>
          )}
          {slide.id === 'canvas-toggle' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCanvasOpen(true)}
              className="h-7 gap-1.5 border-[var(--border-hairline)] text-xs"
            >
              <Layers className="size-3 text-[var(--accent-primary)]" />
              Open Living Canvas
            </Button>
          )}
          {slide.id === 'composer' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setTavilyEnabled(true)}
              className="h-7 gap-1.5 border-[var(--border-hairline)] text-xs"
            >
              <Globe className="size-3 text-[var(--accent-primary)]" />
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
              className="h-7 gap-1.5 border-[var(--border-hairline)] text-xs"
            >
              <Settings className="size-3 text-[var(--accent-primary)]" />
              Open Settings Vault
            </Button>
          )}
        </div>

        {/* Step Dots + Controls */}
        <div className="mt-4 flex items-center justify-between border-t border-[var(--border-hairline)] pt-3">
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
                    ? 'w-5 bg-[var(--accent-primary)]'
                    : 'w-1.5 bg-[var(--text-muted)]/40 hover:bg-[var(--text-secondary)]'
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
              className="h-7 px-2 text-xs text-[var(--text-secondary)]"
            >
              Skip Tour
            </Button>
            {!isFirst && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setTourStep(tourStep - 1)}
                className="h-7 gap-1 border-[var(--border-hairline)] px-2 text-xs"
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
              className="h-7 gap-1 bg-[var(--accent-primary)] px-2.5 text-xs text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)]"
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

export const FeatureTour = memo(FeatureTourImpl);
