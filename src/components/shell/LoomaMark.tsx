'use client';

import { cn } from '@/lib/utils';

export function LoomaMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <rect
        x="3.5"
        y="3.5"
        width="10.5"
        height="10.5"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <rect
        x="10"
        y="10"
        width="10.5"
        height="10.5"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <rect x="10.25" y="10.25" width="3.5" height="3.5" rx="0.5" fill="var(--accent-primary)" />
    </svg>
  );
}
