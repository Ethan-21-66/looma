import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Compass } from 'lucide-react';
import { ContinueChip } from '@/components/showcase/ContinueChip';
import { LaunchWorkspaceButton } from '@/components/showcase/LaunchWorkspaceButton';
import { LiveConsolePreview } from '@/components/showcase/LiveConsolePreview';
import { ShowcaseHeader } from '@/components/showcase/ShowcaseHeader';
import { ShowcaseHeroDemo } from '@/components/showcase/ShowcaseHeroDemo';
import { ShowcaseNarrative } from '@/components/showcase/ShowcaseNarrative';
import {
  ShowcaseInteractionRuntime,
} from '@/components/showcase/ShowcaseSystemPrimitives';
import { WeaveCanvas } from '@/components/showcase/WeaveCanvas';
import { WeavePerfHud } from '@/components/showcase/WeavePerfHud';
import {
  ReleaseGravityFooterToggle,
  ZeroGravityEgg,
} from '@/components/showcase/ZeroGravityEgg';

export const metadata: Metadata = {
  title: 'Looma — Every model. One loom.',
  description:
    'Send each prompt to the model that fits—compare answers side by side, build in a sandboxed canvas, and enforce spend caps on your own keys.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    siteName: 'Looma',
    url: '/',
    title: 'Looma — Every model. One loom.',
    description:
      'Send each prompt to the model that fits—compare answers side by side, build in a sandboxed canvas, and enforce spend caps on your own keys.',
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
      'Send each prompt to the model that fits—compare answers side by side, build in a sandboxed canvas, and enforce spend caps on your own keys.',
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

      {/* Single Fixed Full-Viewport Native-2x Canvas 2D Silk Weave Layer */}
      <WeaveCanvas />
      {/* Dev/Local-Only Weave FPS / Frame-Time HUD (toggled strictly with ?perf=1) */}
      <WeavePerfHud />

      {/* Single Shared-rAF Runtime for Unified Deck Arrival & Fine-Pointer Primitives */}
      <ShowcaseInteractionRuntime />

      {/* Optional Zero-Gravity Easter Egg (footer toggle) */}
      <ZeroGravityEgg />

      {/* Sticky Near-Opaque Showcase Header with 1px Vermilion Scroll-Progress Hairline */}
      <ShowcaseHeader />

      {/* Main Continuous Showcase (Spacious Hero + Unified Arriving Decks 02->07 + CTA Band) */}
      <main
        id="showcase-main"
        tabIndex={-1}
        className="relative z-10 flex flex-1 flex-col overflow-x-clip focus:outline-none"
      >
        {/* 01 · HERO — Optical center slightly above vertical midpoint; 1440x900 shows hero block + clean top edge of preview frame */}
        <section
          id="hero"
          aria-label="Hero"
          className="loom-hero-stage mx-auto flex w-full max-w-[1160px] scroll-mt-20 flex-col items-center px-4 pb-12 text-center sm:px-6 sm:pb-14 lg:px-8 lg:pb-16"
        >
          <div
            data-readable="true"
            data-testid="hero-headline-block"
            className="flex w-full max-w-4xl flex-col items-center"
          >
            {/* 1. Headline first — line-by-line clip-mask reveal (700ms) */}
            <h1 className="max-w-4xl text-[46px] font-semibold tracking-[var(--tracking-display)] leading-[1.03] text-[var(--text-primary)] sm:text-[68px] lg:text-[84px]">
              <span className="loom-line-mask">
                <span className="loom-hero-line-1">Every model.</span>
              </span>
              <span className="loom-line-mask">
                <span className="loom-hero-line-2">
                  One loom
                  <span className="loom-hero-period text-[var(--accent-primary)]">
                    .
                  </span>
                </span>
              </span>
            </h1>

            {/* 2. Subhead (headline -> subhead: 32px, clamp 24–36px) */}
            <p
              data-testid="hero-subhead"
              className="loom-hero-subhead mt-[clamp(24px,3.55svh,36px)] w-full max-w-[54ch] text-balance text-[15px] leading-[1.58] text-[var(--text-secondary)] sm:text-[18px]"
            >
              Send each prompt to the model that fits, compare answers side by
              side, and build runnable artifacts on your own API keys.
            </p>

            {/* 3. CTAs (subhead -> CTAs: 44px) */}
            <div
              data-testid="hero-ctas"
              className="loom-hero-ctas mt-[44px] flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row"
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

            {/* Returning Signed-In Quiet Single-Line Continue Link */}
            <div className="min-h-0">
              <Suspense fallback={null}>
                <ContinueChip />
              </Suspense>
            </div>
          </div>

          {/* 4. Preview Frame (CTAs -> preview frame >= 100px; docks on scroll <= 20px transform only) */}
          <div
            data-testid="hero-preview-wrapper"
            data-scroll-deck="true"
            data-scroll-deck-kind="hero-preview"
            className="loom-hero-frame-in mt-[clamp(112px,29svh,272px)] w-full"
          >
            <div data-deck-surface="true" className="loom-scroll-deck-surface">
              <ShowcaseHeroDemo />
            </div>
          </div>
        </section>

        {/* Stage B Continuous Scroll Narrative (02 ROUTE -> 06 CONTROL, Bidirectional Scroll Decks) */}
        <ShowcaseNarrative />

        {/* Stage C Interactive Live Console Preview / Quick Launch (07, Bidirectional Scroll Deck) */}
        <LiveConsolePreview />

        {/* Closing CTA Band — 7th Weave State "Converge" gathers threads into Launch Live Workspace */}
        <section
          id="final-cta"
          data-weave-anchor="converge"
          data-scroll-deck="true"
          data-scroll-deck-kind="final-cta"
          aria-label="Launch workspace"
          className="relative z-10 mx-auto w-full max-w-[1160px] px-4 pt-10 pb-16 sm:px-6 lg:px-8 lg:pt-12 lg:pb-20"
        >
          <div data-deck-surface="true" className="loom-scroll-deck-surface">
            <div
              data-rim-card="true"
              data-testid="final-cta-band"
              className="loom-card-rim loom-deck-card border border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-10 text-center sm:px-10 sm:py-12 lg:text-left"
            >
              <div className="flex flex-col items-center justify-between gap-6 lg:flex-row">
                <div data-readable="true" className="max-w-2xl">
                  <h2 className="text-balance text-2xl font-semibold tracking-[var(--tracking-heading)] leading-[1.12] text-[var(--text-primary)] sm:text-3xl">
                    Route, compare, and build across every model — with your own
                    keys.
                  </h2>
                  <p className="mt-2.5 text-[15px] leading-[1.58] text-[var(--text-secondary)]">
                    Open the live console with your own provider keys and spend
                    caps already built in.
                  </p>
                </div>
                <div className="flex w-full shrink-0 flex-col gap-3 sm:w-auto sm:flex-row">
                  <LaunchWorkspaceButton
                    href="/workspace"
                    magnetic
                    testId="final-launch-workspace"
                    className="loom-btn loom-btn-magnetic inline-flex min-h-[48px] w-full items-center justify-center gap-2 bg-[var(--accent-fill-strong)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-fill-strong-hover)] sm:w-auto"
                  >
                    <span>Launch Live Workspace</span>
                    <ArrowRight className="loom-btn-arrow size-4" />
                  </LaunchWorkspaceButton>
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
