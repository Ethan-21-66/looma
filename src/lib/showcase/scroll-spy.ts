'use client';

export type ShowcaseSectionId =
  | 'hero'
  | 'route'
  | 'compare'
  | 'canvas'
  | 'studio'
  | 'control'
  | 'live-console-preview';

export interface ShowcaseSectionMeta {
  index: string;
  id: ShowcaseSectionId;
  headingId: string | null;
  name: string;
  state: string;
  navLabel: string | null;
}

export const SHOWCASE_SECTIONS: readonly ShowcaseSectionMeta[] = [
  {
    index: '01',
    id: 'hero',
    headingId: null,
    name: 'HERO',
    state: 'DRIFT',
    navLabel: null,
  },
  {
    index: '02',
    id: 'route',
    headingId: 'section-route-heading',
    name: 'ROUTE',
    state: 'CONVERGE',
    navLabel: 'Route',
  },
  {
    index: '03',
    id: 'compare',
    headingId: 'section-compare-heading',
    name: 'COMPARE',
    state: 'PARALLEL',
    navLabel: 'Compare',
  },
  {
    index: '04',
    id: 'canvas',
    headingId: 'section-canvas-heading',
    name: 'CANVAS',
    state: 'PLANE',
    navLabel: 'Canvas',
  },
  {
    index: '05',
    id: 'studio',
    headingId: 'section-studio-heading',
    name: 'STUDIO',
    state: 'FILMSTRIP',
    navLabel: 'Studio',
  },
  {
    index: '06',
    id: 'control',
    headingId: 'section-control-heading',
    name: 'CONTROL',
    state: 'LATTICE',
    navLabel: 'Control',
  },
  {
    index: '07',
    id: 'live-console-preview',
    headingId: 'section-console-preview-heading',
    name: 'PREVIEW',
    state: 'LIVE',
    navLabel: 'Preview',
  },
] as const;

type Listener = (state: {
  activeId: ShowcaseSectionId;
  activeIndex: number;
  scrollPct: number;
}) => void;

const listeners = new Set<Listener>();
let observer: IntersectionObserver | null = null;
let initialized = false;
let currentState: {
  activeId: ShowcaseSectionId;
  activeIndex: number;
  scrollPct: number;
} = {
  activeId: 'hero',
  activeIndex: 0,
  scrollPct: 0,
};

function getHeadingElement(sec: ShowcaseSectionMeta): Element | null {
  if (sec.headingId) {
    return document.getElementById(sec.headingId) ?? document.getElementById(sec.id);
  }
  return document.querySelector('#hero h1') ?? document.getElementById(sec.id);
}

function recomputeAndEmit() {
  if (typeof window === 'undefined') return;
  const y = window.scrollY;
  const maxScroll = Math.max(
    1,
    document.documentElement.scrollHeight - window.innerHeight
  );
  const scrollPct = Math.min(1, Math.max(0, y / maxScroll));

  // A section becomes active once its heading crosses ~45% of viewport height (covers centered 5/7 splits like 04 Canvas)
  const thresholdY = window.innerHeight * 0.45;
  let activeIndex = 0;

  if (y > 4) {
    for (let i = 1; i < SHOWCASE_SECTIONS.length; i++) {
      const target = getHeadingElement(SHOWCASE_SECTIONS[i]);
      if (!target) continue;
      const rect = target.getBoundingClientRect();
      if (rect.height > 0 && rect.top <= thresholdY) {
        activeIndex = i;
      }
    }
  }

  const activeId = SHOWCASE_SECTIONS[activeIndex]?.id ?? 'hero';
  if (
    activeId !== currentState.activeId ||
    activeIndex !== currentState.activeIndex ||
    Math.abs(scrollPct - currentState.scrollPct) > 0.002
  ) {
    currentState = { activeId, activeIndex, scrollPct };
    for (const cb of listeners) {
      cb(currentState);
    }
  }
}

function attachSharedObserver() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver(
      () => {
        recomputeAndEmit();
      },
      {
        // Trigger precisely as headings cross the 35% viewport line
        rootMargin: '-35% 0px -65% 0px',
        threshold: 0,
      }
    );

    for (const sec of SHOWCASE_SECTIONS) {
      const el = getHeadingElement(sec);
      if (el) observer.observe(el);
    }
  }

  window.addEventListener('scroll', recomputeAndEmit, { passive: true });
  window.addEventListener('resize', recomputeAndEmit, { passive: true });
  recomputeAndEmit();
}

function detachSharedObserverIfIdle() {
  if (!initialized || listeners.size > 0 || typeof window === 'undefined') return;
  observer?.disconnect();
  observer = null;
  window.removeEventListener('scroll', recomputeAndEmit);
  window.removeEventListener('resize', recomputeAndEmit);
  initialized = false;
}

/**
 * Single shared IntersectionObserver scroll-spy source of truth for BOTH
 * ShowcaseHeader (nav sliding underline) and WeaveTelemetryRail (ticks & readout).
 */
export function subscribeShowcaseScrollSpy(cb: Listener): () => void {
  listeners.add(cb);
  attachSharedObserver();
  cb(currentState);
  return () => {
    listeners.delete(cb);
    detachSharedObserverIfIdle();
  };
}
