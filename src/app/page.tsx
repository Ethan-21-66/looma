import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Compass } from 'lucide-react';
import { ContinueChip } from '@/components/showcase/ContinueChip';
import { LiveConsolePreview } from '@/components/showcase/LiveConsolePreview';
import { ShowcaseHeader } from '@/components/showcase/ShowcaseHeader';
import { ShowcaseHeroDemo } from '@/components/showcase/ShowcaseHeroDemo';
import { ShowcaseNarrative } from '@/components/showcase/ShowcaseNarrative';
import {
  IndexLabelDecode,
  ShowcaseInteractionRuntime,
} from '@/components/showcase/ShowcaseSystemPrimitives';
import { VerifiedProviderStrip } from '@/components/showcase/VerifiedProviderStrip';
import { WeaveCanvas } from '@/components/showcase/WeaveCanvas';

export const metadata: Metadata = {
  title: 'Looma — Every model. One loom.',
  description:
    'Multi-model AI workspace and console uniting adaptive routing, side-by-side comparison, Living Canvas, and Kling Media Studio.',
  openGraph: {
    type: 'website',
    siteName: 'Looma',
    title: 'Looma — Every model. One loom.',
    description:
      'Multi-model AI workspace and console uniting adaptive routing, side-by-side comparison, Living Canvas, and Kling Media Studio.',
    images: [
      {
        url: '/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'Looma — Every model. One loom.',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Looma — Every model. One loom.',
    description:
      'Multi-model AI workspace and console uniting adaptive routing, side-by-side comparison, Living Canvas, and Kling Media Studio.',
    images: ['/opengraph-image'],
  },
};

export default function ShowcasePage() {
  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Skip Link */}
      <a
        href="#showcase-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-md focus:border focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[var(--text-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]"
      >
        Skip to main content
      </a>

      {/* Single Fixed Full-Viewport WebGL2 Instanced Weave Layer */}
      <WeaveCanvas />

      {/* Single Shared-rAF Runtime for Once-Only Reveals & Fine-Pointer Primitives */}
      <ShowcaseInteractionRuntime />

      {/* Sticky Near-Opaque Showcase Header */}
      <ShowcaseHeader />

      {/* Main Continuous Showcase (Hero + Stage B Narrative + Stage C Live Console Preview + CTA Band) */}
      <main
        id="showcase-main"
        tabIndex={-1}
        className="relative z-10 flex flex-1 flex-col focus:outline-none"
      >
        {/* 01 · HERO (preview frame scaled & naturally cropped by 1440×900 fold, followed by Verified Provider Strip) */}
        <section
          aria-label="Hero"
          className="mx-auto flex w-full max-w-[1160px] flex-col items-center px-4 pt-14 pb-16 text-center sm:px-6 sm:pt-20 sm:pb-24 lg:px-8 lg:pt-24"
        >
          <div
            data-readable="true"
            className="flex w-full max-w-4xl flex-col items-center"
          >
            {/* Eyebrow (mono index-label decode, no static orange dot) */}
            <div className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-1.5">
              <IndexLabelDecode
                text="LOOMA · MULTI-MODEL AI WORKSPACE & CONSOLE"
                className="text-[10.5px] tracking-[0.12em] text-[var(--text-secondary)] sm:text-xs sm:tracking-[0.14em]"
              />
            </div>

            {/* Server-Rendered Display Headline with 700ms Line-Masked Reveal & Signal Vermilion Final Period */}
            <h1 className="mt-6 max-w-4xl text-[44px] font-semibold tracking-[var(--tracking-display)] leading-[1.03] text-[var(--text-primary)] sm:text-[66px] lg:text-[80px]">
              <span className="loom-line-mask">
                <span className="loom-line-reveal">Every model.</span>
              </span>
              <span className="loom-line-mask">
                <span className="loom-line-reveal loom-line-reveal-delay">
                  One loom
                  <span className="text-[var(--accent-primary)]">.</span>
                </span>
              </span>
            </h1>

            {/* Single Benefit-Driven Tagline (62ch measure, text-wrap: balance, no comma list) */}
            <p className="mt-5 w-full max-w-[62ch] text-balance text-[15px] leading-[1.58] text-[var(--text-secondary)] sm:text-[17px]">
              Route every prompt to the right frontier model with full
              side-by-side visibility and per-token control over your own keys.
            </p>

            {/* ONE Primary CTA (magnetic <= 6px) + ONE Quiet Ghost Secondary CTA */}
            <div className="mt-8 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
              <Link
                href="/workspace"
                data-magnetic="true"
                className="loom-btn loom-btn-magnetic inline-flex min-h-[48px] w-full max-w-[300px] items-center justify-center gap-2 bg-[var(--accent-fill-strong)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-fill-strong-hover)] sm:w-auto sm:max-w-none"
              >
                <span>Launch Live Workspace</span>
                <ArrowRight className="loom-btn-arrow size-4" />
              </Link>

              <Link
                href="/workspace?tour=1"
                className="loom-btn inline-flex min-h-[48px] w-full max-w-[300px] items-center justify-center gap-2 border border-transparent bg-transparent px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)] sm:w-auto sm:max-w-none"
              >
                <Compass className="size-4 text-[var(--accent-primary)]" />
                <span>5-Step Feature Tour</span>
              </Link>
            </div>
          </div>

          {/* Returning Signed-In Quiet Single-Line Continue Link (below CTA row, never auto-skips /) */}
          <Suspense fallback={null}>
            <ContinueChip />
          </Suspense>

          {/* Interactive Prompt-to-Route Preview Frame (fold-cropped to invite scrolling) */}
          <ShowcaseHeroDemo />

          {/* Verified Provider Strip — 1px hairline band derived from MODEL_CATALOG */}
          <VerifiedProviderStrip />
        </section>

        {/* Stage B Continuous Scroll Narrative (02 ROUTE -> 06 CONTROL) */}
        <ShowcaseNarrative />

        {/* Stage C Interactive Live Console Preview / Quick Launch (07) */}
        <LiveConsolePreview />

        {/* Closing CTA Band (aligned to shared 1160px container, generous vertical separation from Stage C) */}
        <section
          aria-label="Launch workspace"
          className="relative z-10 mx-auto w-full max-w-[1160px] px-4 pt-6 pb-16 sm:px-6 lg:px-8 lg:pt-8 lg:pb-24"
        >
          <div
            data-rim-card="true"
            data-loom-reveal="true"
            className="loom-card-rim loom-reveal flex flex-col items-center justify-between gap-4 border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-6 text-center sm:flex-row sm:px-6 sm:text-left"
          >
            <div>
              <IndexLabelDecode
                text="READY WHEN YOU ARE"
                className="text-[10.5px]"
              />
              <p className="mt-1 text-base font-semibold tracking-tight text-[var(--text-primary)]">
                Open the full three-zone console.
              </p>
            </div>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Link
                href="/workspace"
                className="loom-btn inline-flex min-h-[44px] items-center justify-center gap-2 bg-[var(--accent-fill-strong)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-fill-strong-hover)]"
              >
                <span>Launch Live Workspace</span>
                <ArrowRight className="loom-btn-arrow size-3.5" />
              </Link>
              <Link
                href="/workspace?tour=1"
                className="loom-btn loom-btn-secondary inline-flex min-h-[44px] items-center justify-center gap-2 border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-medium text-[var(--text-primary)]"
              >
                <Compass className="size-3.5 text-[var(--accent-primary)]" />
                <span>5-Step Feature Tour</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Architectural Hairline Footer (human-readable labels only, aligned to 1160px) */}
      <footer className="relative z-10 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3 px-4 py-4 font-mono text-[11px] text-[var(--text-muted)] sm:px-6 lg:px-8">
          <span>LOOMA WORKSPACE · MULTI-MODEL CONSOLE</span>
          <nav aria-label="Footer navigation" className="flex items-center gap-5">
            <Link
              href="/workspace"
              className="rounded-sm transition-colors hover:text-[var(--text-primary)]"
            >
              Workspace
            </Link>
            <Link
              href="/studio"
              className="rounded-sm transition-colors hover:text-[var(--text-primary)]"
            >
              Studio
            </Link>
            <Link
              href="/settings"
              className="rounded-sm transition-colors hover:text-[var(--text-primary)]"
            >
              Settings
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
