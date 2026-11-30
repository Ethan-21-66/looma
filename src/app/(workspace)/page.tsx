'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import {
  Columns2,
  FileCode2,
  Globe,
  Layers,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { UnifiedComposer } from '@/components/chat/UnifiedComposer';
import { OnboardingModal } from '@/components/shell/OnboardingModal';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const STARTER_CARDS = [
  {
    title: 'Split Compare Critique',
    description: 'Benchmark Gemini 2.5 Pro vs Claude Sonnet 4 on an API design.',
    prompt: '/compare Design a rate-limiting strategy for multi-tenant SSE streams.',
    icon: Columns2,
    mode: 'compare' as const,
  },
  {
    title: 'Living Canvas Prototype',
    description: 'Draft an interactive React dashboard or Mermaid system diagram.',
    prompt: '/canvas Build a Mermaid sequence diagram for Clerk JWT + Supabase RLS.',
    icon: FileCode2,
    mode: 'chat' as const,
  },
  {
    title: 'Web-Grounded Brief',
    description: 'Research current benchmarks with real-time Tavily citations.',
    prompt: 'Summarize the latest multimodal context window benchmarks with citations.',
    icon: Globe,
    mode: 'chat' as const,
  },
];

export default function NewThreadPage() {
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [previewSkeleton, setPreviewSkeleton] = useState(false);
  const {
    mode,
    hasCompletedOnboarding,
    setDraft,
    setMode,
    setCanvasOpen,
    setTavilyEnabled,
  } = useWorkspaceStore();

  useEffect(() => {
    if (!hasCompletedOnboarding) {
      const timer = setTimeout(() => setOnboardingOpen(true), 250);
      return () => clearTimeout(timer);
    }
  }, [hasCompletedOnboarding]);

  const handleStarterClick = (card: (typeof STARTER_CARDS)[number]) => {
    setMode(card.mode);
    setDraft('new', card.prompt);
    if (card.prompt.startsWith('/canvas')) {
      setCanvasOpen(true);
    }
    if (card.title.includes('Web-Grounded')) {
      setTavilyEnabled(true);
    }
  };

  return (
    <div className="flex flex-1 flex-col justify-between p-4 sm:p-6">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center py-8">
        <div className="mb-4 flex items-center gap-3">
          <Image
            src="/logo.svg"
            alt="Looma"
            width={40}
            height={40}
            className="rounded-xl shadow-sm"
          />
          <Badge variant="secondary" className="gap-1.5 px-2.5 py-1 text-xs">
            <Sparkles className="size-3 text-primary" />
            <span>Adaptive {mode.toUpperCase()} Workspace</span>
          </Badge>
        </div>

        <h1 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">
          Where should we start today?
        </h1>
        <p className="mt-2 max-w-lg text-center text-sm text-muted-foreground">
          Switch models mid-thread without losing state, compare responses side
          by side, or iterate live artifacts in the Canvas drawer.
        </p>

        {/* Quick Starter Cards */}
        <div className="mt-8 grid w-full gap-3 sm:grid-cols-3">
          {STARTER_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.title}
                type="button"
                onClick={() => handleStarterClick(card)}
                className="group flex flex-col items-start rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-primary/50 hover:shadow-sm"
              >
                <div className="mb-2.5 flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                  <Icon className="size-4" />
                </div>
                <span className="text-sm font-medium">{card.title}</span>
                <span className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {card.description}
                </span>
              </button>
            );
          })}
        </div>

        {/* Utility Bar for Slice 1 Verification */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOnboardingOpen(true)}
            className="gap-1.5 text-xs"
          >
            <Wand2 className="size-3.5 text-primary" />
            3-Step Tour
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCanvasOpen(true)}
            className="gap-1.5 text-xs"
          >
            <Layers className="size-3.5 text-primary" />
            Open Living Canvas
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPreviewSkeleton((prev) => !prev)}
            className="text-xs text-muted-foreground"
          >
            {previewSkeleton ? 'Show Live Composer' : 'Preview Composer Skeleton'}
          </Button>
        </div>
      </div>

      {/* Pinned Composer */}
      <div className="pt-2">
        <UnifiedComposer threadKey="new" isLoading={previewSkeleton} />
      </div>

      <OnboardingModal open={onboardingOpen} onOpenChange={setOnboardingOpen} />
    </div>
  );
}
