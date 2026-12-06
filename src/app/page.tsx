import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Compass } from 'lucide-react';
import { ContinueChip } from '@/components/showcase/ContinueChip';
import { HeroLoomHead } from '@/components/showcase/HeroLoomHead';
import { LaunchWorkspaceButton } from '@/components/showcase/LaunchWorkspaceButton';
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
import { WeavePerfHud } from '@/components/showcase/WeavePerfHud';
import { WeaveTelemetryRail } from '@/components/showcase/WeaveTelemetryRail';
// OPTIONAL Stage 6 modules (cleanly removable):
import { ShowcasePreloader } from '@/components/showcase/ShowcasePreloader';
import {
  ReleaseGravityFooterToggle,
  ZeroGravityEgg,
} from '@/components/showcase/ZeroGravityEgg';

export const metadata: Metadata = {
  title: 'Looma — Every model. One loom.',
  description:
    'Route every prompt to the right frontier model with full side-by-side visibility, Living Canvas, Media Studio, and per-token control over your own keys.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    siteName: 'Looma',
    url: '/',
    title: 'Looma — Every model. One loom.',
    description:
      'Route every prompt to the right frontier model with full side-by-side visibility, Living Canvas, Media Studio, and per-token control over your own keys.',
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
      'Route every prompt to the right frontier model with full side-by-side visibility, Living Canvas, Media Studio, and per-token control over your own keys.',
    images: ['/opengraph-image'],
  },
};

export default function ShowcasePage() {
  return (
    <div className="loom-studio-backdrop relative flex min-h-screen flex-col text-[var(--text-primary)]">
      {/* Skip Link */}
      <a
        href="#showcase-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-md focus:border focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[var(--text-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]"
      >
        Skip to main content
      </a>

      {/* Single Fixed Full-Viewport WebGL2 Instanced Weave Layer */}
      <WeaveCanvas />
      {/* Dev/Local-Only Weave FPS / Frame-Time HUD (toggled strictly with ?perf=1) */}
      <WeavePerfHud />

      {/* Single Shared-rAF Runtime for Once-Only Reveals & Fine-Pointer Primitives */}
      <ShowcaseInteractionRuntime />

      {/* OPTIONAL Stage 6: Non-blocking <= 500ms first-visit hairline preloader + Zero-Gravity easter egg */}
      <ShowcasePreloader />
      <ZeroGravityEgg />

      {/* Fixed Right-Edge Weave Telemetry Rail (>= 1280px only) */}
      <WeaveTelemetryRail />

      {/* Sticky Near-Opaque Showcase Header */}
      <ShowcaseHeader />

      {/* Main Continuous Showcase (Hero + Stage B Narrative + Stage C Live Console Preview + CTA Band) */}
      <main
        id="showcase-main"
        tabIndex={-1}
        className="relative z-10 flex flex-1 flex-col focus:outline-none"
      >
        {/* 01 · HERO (100svh fold discipline: Loom Head datum -> lowered optical headline -> Hero Console) */}
        <section
          id="hero"
          aria-label="Hero"
          className="mx-auto flex min-h-[96svh] w-full max-w-[1160px] scroll-mt-20 flex-col items-center justify-start px-4 pt-4 pb-20 text-center sm:px-6 sm:pt-5 sm:pb-24 lg:px-8 lg:pt-6 lg:pb-24"
        >
          {/* Top Provider Datum & 5 Monospace Harness Anchors aligned to descending Canvas 2D warp threads */}
          <HeroLoomHead />

          <div
            data-readable="true"
            className="mt-9 flex w-full max-w-4xl flex-col items-center sm:mt-12 lg:mt-14"
          >
            {/* Server-Rendered Display Headline with Masked Reveal & Signal Vermilion Final Period Pulse */}
            <h1 className="max-w-4xl text-[44px] font-semibold tracking-[var(--tracking-display)] leading-[1.03] text-[var(--text-primary)] sm:text-[66px] lg:text-[80px]">
              <span className="loom-line-mask">
                <span className="loom-line-reveal">Every model.</span>
              </span>
              <span className="loom-line-mask">
                <span className="loom-line-reveal loom-line-reveal-delay">
                  One loom
                  <span className="loom-period-pulse text-[var(--accent-primary)]">.</span>
                </span>
              </span>
            </h1>

            {/* Single Benefit-Driven Tagline */}
            <p
              data-testid="hero-subhead"
              className="loom-hero-subhead mt-4 w-full max-w-[62ch] text-balance text-[15px] leading-[1.56] text-[var(--text-secondary)] sm:text-[17px]"
            >
              Route every prompt to the right frontier model with full
              side-by-side visibility and per-token control over your own keys.
            </p>

            {/* ONE Primary CTA + ONE Quiet Ghost Secondary CTA */}
            <div
              data-testid="hero-ctas"
              className="loom-hero-ctas mt-6 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row"
            >
              <LaunchWorkspaceButton
                href="/workspace"
                magnetic
                testId="hero-launch-workspace"
                className="loom-btn loom-btn-magnetic inline-flex min-h-[48px] w-full max-w-[300px] items-center justify-center gap-2 bg-[var(--accent-fill-strong)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-fill-strong-hover)] sm:w-auto sm:max-w-none"
              >
                <span>Launch Live Workspace</span>
                <ArrowRight className="loom-btn-arrow size-4" />
              </LaunchWorkspaceButton>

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
          <div className="loom-hero-ctas">
            <Suspense fallback={null}>
              <ContinueChip />
            </Suspense>
          </div>

          {/* Interactive Prompt-to-Route Preview Frame (+60ms after CTAs; typing begins after frame lands) */}
          <div data-testid="hero-preview-wrapper" className="loom-hero-frame w-full">
            <ShowcaseHeroDemo />
            {/* Verified Provider Strip — 1px hairline band derived from MODEL_CATALOG */}
            <VerifiedProviderStrip />
          </div>
        </section>

        {/* Stage B Continuous Scroll Narrative (02 ROUTE -> 06 CONTROL) */}
        <ShowcaseNarrative />

        {/* Stage C Interactive Live Console Preview / Quick Launch (07) */}
        <LiveConsolePreview />

        {/* Closing CTA Band (larger architectural stage, clear one-line promise, Launch Live Workspace) */}
        <section
          id="final-cta"
          data-choreo-section="true"
          aria-label="Launch workspace"
          className="relative z-10 mx-auto w-full max-w-[1160px] px-4 pt-4 pb-16 sm:px-6 lg:px-8 lg:pt-6 lg:pb-20"
        >
          <div
            data-rim-card="true"
            data-testid="final-cta-band"
            className="loom-card-rim loom-choreo-card border border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-10 text-center sm:px-10 sm:py-12 lg:text-left"
          >
            <div className="loom-parallax-inner flex flex-col items-center justify-between gap-6 lg:flex-row">
              <div className="max-w-2xl">
                <IndexLabelDecode
                  text="READY WHEN YOU ARE"
                  className="text-xs"
                />
                <h2 className="loom-line-mask mt-3 text-balance text-2xl font-semibold tracking-[var(--tracking-heading)] leading-[1.12] text-[var(--text-primary)] sm:text-3xl">
                  <span className="loom-choreo-headline">
                    Route, compare, and build across every frontier model — with
                    your own keys.
                  </span>
                </h2>
              </div>
              <div className="flex w-full shrink-0 flex-col gap-3 sm:w-auto sm:flex-row">
                <div
                  style={{ ['--choreo-i' as string]: 0 }}
                  className="loom-choreo-item"
                >
                  <LaunchWorkspaceButton
                    href="/workspace"
                    magnetic
                    testId="final-launch-workspace"
                    className="loom-btn loom-btn-magnetic inline-flex min-h-[48px] w-full items-center justify-center gap-2 bg-[var(--accent-fill-strong)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-fill-strong-hover)] sm:w-auto"
                  >
                    <span>Launch Live Workspace</span>
                    <ArrowRight className="loom-btn-arrow size-4" />
                  </LaunchWorkspaceButton>
                </div>
                <div
                  style={{ ['--choreo-i' as string]: 1 }}
                  className="loom-choreo-item"
                >
                  <Link
                    href="/workspace?tour=1"
                    className="loom-btn loom-btn-secondary inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] sm:w-auto"
                  >
                    <Compass className="size-4 text-[var(--accent-primary)]" />
                    <span>5-Step Feature Tour</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Refined Architectural Hairline Footer (real routes only; theme toggle stays in top nav only) */}
      <footer className="relative z-10 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
        <div className="mx-auto flex max-w-[1160px] flex-col items-center justify-between gap-4 px-4 py-6 font-mono text-xs text-[var(--text-muted)] sm:flex-row sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 sm:justify-start">
            <span className="font-semibold text-[var(--text-secondary)]">
              LOOMA
            </span>
            <span aria-hidden="true">·</span>
            <span>© 2026 Looma. All rights reserved.</span>
          </div>

          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center justify-center gap-5"
          >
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
            <ReleaseGravityFooterToggle />
          </nav>
        </div>
      </footer>
    </div>
  );
}
