'use client';

import type { MouseEvent, ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  parseWorkspaceLaunchIntent,
  savePendingLaunchIntent,
} from '@/lib/showcase/launch-intent';
import { isStaticMotionPreferred } from '@/lib/showcase/raf-scheduler';

const WEAVE_TIGHTEN_DURATION_MS = 500;

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => {
    finished: Promise<void>;
  };
};

/**
 * Primary "Launch Live Workspace" button that runs a 500-600ms weave-tightening
 * transition (View Transitions API with clean CSS fallback) into /workspace
 * while preserving launch intent safely across Clerk sign-in redirects.
 */
export function LaunchWorkspaceButton({
  href = '/workspace',
  className,
  children,
  magnetic = false,
  testId,
}: {
  href?: string;
  className?: string;
  children: ReactNode;
  magnetic?: boolean;
  testId?: string;
}) {
  const router = useRouter();

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // Allow modifier clicks (new tab/window) to behave natively
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    // Persist validated launch intent before navigation so Clerk redirects never drop it
    if (href.includes('?')) {
      const intent = parseWorkspaceLaunchIntent(href.slice(href.indexOf('?')));
      if (intent) {
        savePendingLaunchIntent(intent);
      }
    }

    // Instant navigation under prefers-reduced-motion or Save-Data
    if (isStaticMotionPreferred()) {
      return;
    }

    event.preventDefault();

    // Signal WeaveCanvas to tighten warp threads over ~540ms
    window.dispatchEvent(
      new CustomEvent('looma:weave-tighten', {
        detail: { durationMs: WEAVE_TIGHTEN_DURATION_MS },
      })
    );

    const root = document.documentElement;
    root.classList.add('loom-launching');

    window.setTimeout(() => {
      const doc = document as ViewTransitionDocument;
      const navigate = () => {
        router.push(href);
        window.setTimeout(() => {
          root.classList.remove('loom-launching');
        }, 120);
      };

      if (typeof doc.startViewTransition === 'function') {
        try {
          doc.startViewTransition(() => {
            navigate();
          });
          return;
        } catch {
          // Fall back cleanly if a transition is already active
        }
      }

      navigate();
    }, WEAVE_TIGHTEN_DURATION_MS);
  };

  return (
    <Link
      href={href}
      onClick={handleClick}
      data-magnetic={magnetic ? 'true' : undefined}
      data-testid={testId}
      className={className}
    >
      {children}
    </Link>
  );
}
