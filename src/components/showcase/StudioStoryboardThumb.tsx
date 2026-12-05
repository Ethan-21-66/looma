'use client';

export function StudioStoryboardThumb({
  variant,
  className = 'h-14 w-full',
}: {
  variant: 0 | 1 | 2;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 160 72"
      fill="none"
      aria-hidden="true"
      className={className}
      preserveAspectRatio="xMidYMid slice"
    >
      {/* Base token canvas */}
      <rect
        x="0.5"
        y="0.5"
        width="159"
        height="71"
        rx="4"
        fill="var(--bg-surface)"
        stroke="var(--border-hairline)"
      />

      {/* Subtle architectural perspective grid */}
      <line
        x1="0"
        y1="48"
        x2="160"
        y2="48"
        stroke="var(--border-hairline)"
        strokeWidth="0.75"
      />
      <line
        x1="80"
        y1="8"
        x2="80"
        y2="64"
        stroke="var(--border-hairline)"
        strokeWidth="0.6"
        strokeDasharray="2 3"
      />

      {variant === 0 && (
        <>
          {/* Frame 01: Obsidian monolithic slab + vermilion edge light */}
          <polygon
            points="34,54 58,18 106,18 126,54"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          <line
            x1="58"
            y1="18"
            x2="106"
            y2="18"
            stroke="var(--accent-primary)"
            strokeWidth="1.5"
          />
          <line
            x1="106"
            y1="18"
            x2="126"
            y2="54"
            stroke="var(--accent-primary)"
            strokeWidth="1.25"
            strokeOpacity="0.85"
          />
          <circle
            cx="58"
            cy="18"
            r="2"
            fill="var(--accent-primary)"
          />
          {/* Corner crop marks */}
          <path
            d="M10 14V10H14M146 10H150V14M10 58V62H14M146 62H150V58"
            stroke="var(--text-muted)"
            strokeWidth="0.9"
            strokeOpacity="0.65"
          />
        </>
      )}

      {variant === 1 && (
        <>
          {/* Frame 02: Isometric camera pan / kinetic trajectory */}
          <rect
            x="24"
            y="18"
            width="42"
            height="32"
            rx="2"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="0.9"
          />
          <rect
            x="94"
            y="14"
            width="42"
            height="36"
            rx="2"
            fill="var(--bg-subtle)"
            stroke="var(--accent-primary)"
            strokeWidth="1.1"
          />
          <path
            d="M66 34 C76 26, 84 26, 94 32"
            stroke="var(--accent-primary)"
            strokeWidth="1.25"
            strokeDasharray="3 2"
          />
          <polygon points="94,32 88,29 89,35" fill="var(--accent-primary)" />
          <line
            x1="32"
            y1="28"
            x2="58"
            y2="28"
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          <line
            x1="102"
            y1="26"
            x2="128"
            y2="26"
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
        </>
      )}

      {variant === 2 && (
        <>
          {/* Frame 03: Wireframe architectural corridor + focal reticle */}
          <polygon
            points="16,12 144,12 118,28 42,28"
            fill="none"
            stroke="var(--border-strong)"
            strokeWidth="0.85"
          />
          <polygon
            points="42,28 118,28 118,54 42,54"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="0.95"
          />
          <line
            x1="16"
            y1="62"
            x2="42"
            y2="54"
            stroke="var(--border-strong)"
            strokeWidth="0.85"
          />
          <line
            x1="144"
            y1="62"
            x2="118"
            y2="54"
            stroke="var(--border-strong)"
            strokeWidth="0.85"
          />
          <circle
            cx="80"
            cy="41"
            r="7"
            stroke="var(--accent-primary)"
            strokeWidth="1.25"
          />
          <circle cx="80" cy="41" r="1.8" fill="var(--accent-primary)" />
        </>
      )}
    </svg>
  );
}
