'use client';

const FRAME_TIMECODES = ['00:00:01:08', '00:00:04:12', '00:00:08:20'] as const;

/**
 * Refined blueprint / isometric vector frames for Kling AI Studio.
 * Token-only geometry: coordinate tick rulers, optical aperture crosshairs, registration corners,
 * isometric drafting solids with Signal Vermilion highlight edges, and monospace timecodes.
 */
export function StudioStoryboardThumb({
  variant,
  className = 'h-24 w-full',
  showTimecode = true,
}: {
  variant: 0 | 1 | 2;
  className?: string;
  showTimecode?: boolean;
}) {
  const timecode = FRAME_TIMECODES[variant];

  return (
    <svg
      viewBox="0 0 240 120"
      fill="none"
      aria-hidden="true"
      className={className}
      preserveAspectRatio="xMidYMid slice"
    >
      {/* Blueprint paper / obsidian drafting plate */}
      <rect
        x="0.5"
        y="0.5"
        width="239"
        height="119"
        rx="4"
        fill="var(--bg-surface)"
        stroke="var(--border-hairline)"
      />

      {/* Fine top coordinate ruler ticks */}
      {[24, 48, 72, 96, 120, 144, 168, 192, 216].map((x) => (
        <line
          key={`tx-${x}`}
          x1={x}
          y1="1"
          x2={x}
          y2={x % 48 === 0 ? '8' : '4.5'}
          stroke="var(--border-strong)"
          strokeWidth="0.75"
        />
      ))}

      {/* Fine left coordinate ruler ticks */}
      {[24, 48, 72, 96].map((y) => (
        <line
          key={`ty-${y}`}
          x1="1"
          y1={y}
          x2={y === 48 || y === 96 ? '7' : '4'}
          y2={y}
          stroke="var(--border-strong)"
          strokeWidth="0.75"
        />
      ))}

      {/* Subtle architectural datum grid */}
      <line
        x1="12"
        y1="60"
        x2="228"
        y2="60"
        stroke="var(--border-hairline)"
        strokeWidth="0.75"
        strokeDasharray="3 4"
      />
      <line
        x1="120"
        y1="12"
        x2="120"
        y2="108"
        stroke="var(--border-hairline)"
        strokeWidth="0.75"
        strokeDasharray="3 4"
      />

      {/* Optical registration corner marks */}
      <path
        d="M12 20V12H20M220 12H228V20M12 100V108H20M220 108H228V100"
        stroke="var(--text-muted)"
        strokeWidth="0.9"
        strokeOpacity="0.7"
      />

      {variant === 0 && (
        <>
          {/* Frame 01: Isometric architectural monolith + aperture crosshair */}
          <polygon
            points="120,24 172,46 120,68 68,46"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          <polygon
            points="68,46 120,68 120,96 68,74"
            fill="var(--bg-canvas)"
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          <polygon
            points="172,46 120,68 120,96 172,74"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          {/* Vermilion edge-light rim along isometric crest */}
          <polyline
            points="68,46 120,24 172,46"
            stroke="var(--accent-primary)"
            strokeWidth="1.5"
          />
          <circle cx="120" cy="68" r="3" stroke="var(--accent-primary)" strokeWidth="1.2" />
          <circle cx="120" cy="68" r="1" fill="var(--accent-primary)" />
        </>
      )}

      {variant === 1 && (
        <>
          {/* Frame 02: Isometric dolly camera trajectory + keyframe frustum */}
          <polygon
            points="44,44 82,30 102,42 64,56"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          <polygon
            points="44,44 64,56 64,82 44,70"
            fill="var(--bg-canvas)"
            stroke="var(--border-strong)"
            strokeWidth="0.9"
          />
          <polygon
            points="146,34 190,22 206,36 162,48"
            fill="var(--bg-subtle)"
            stroke="var(--accent-primary)"
            strokeWidth="1.15"
          />
          <polygon
            points="146,34 162,48 162,84 146,70"
            fill="var(--bg-canvas)"
            stroke="var(--border-strong)"
            strokeWidth="0.9"
          />
          <polygon
            points="206,36 162,48 162,84 206,72"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="0.9"
          />
          {/* Motion Bezier vector */}
          <path
            d="M84 56 C106 38, 128 38, 146 52"
            stroke="var(--accent-primary)"
            strokeWidth="1.4"
            strokeDasharray="4 3"
          />
          <circle cx="84" cy="56" r="2.2" fill="var(--text-muted)" />
          <circle cx="146" cy="52" r="2.5" fill="var(--accent-primary)" />
        </>
      )}

      {variant === 2 && (
        <>
          {/* Frame 03: Perspective blueprint corridor + calibrated optical reticle */}
          <polygon
            points="30,22 210,22 172,40 68,40"
            fill="none"
            stroke="var(--border-strong)"
            strokeWidth="0.9"
          />
          <rect
            x="68"
            y="40"
            width="104"
            height="46"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          <line x1="30" y1="98" x2="68" y2="86" stroke="var(--border-strong)" strokeWidth="0.9" />
          <line x1="210" y1="98" x2="172" y2="86" stroke="var(--border-strong)" strokeWidth="0.9" />
          {/* Optical aperture crosshair */}
          <circle cx="120" cy="63" r="14" stroke="var(--accent-primary)" strokeWidth="1.15" />
          <circle cx="120" cy="63" r="6" stroke="var(--border-strong)" strokeWidth="0.9" />
          <line x1="98" y1="63" x2="112" y2="63" stroke="var(--accent-primary)" strokeWidth="1" />
          <line x1="128" y1="63" x2="142" y2="63" stroke="var(--accent-primary)" strokeWidth="1" />
          <line x1="120" y1="45" x2="120" y2="55" stroke="var(--accent-primary)" strokeWidth="1" />
          <line x1="120" y1="71" x2="120" y2="81" stroke="var(--accent-primary)" strokeWidth="1" />
          <circle cx="120" cy="63" r="1.8" fill="var(--accent-primary)" />
        </>
      )}

      {showTimecode && (
        <g>
          <rect
            x="162"
            y="95"
            width="66"
            height="16"
            rx="2"
            fill="var(--bg-canvas)"
            stroke="var(--border-hairline)"
            strokeWidth="0.75"
          />
          <text
            x="195"
            y="106"
            textAnchor="middle"
            fill="var(--text-secondary)"
            fontSize="8.5"
            fontFamily="var(--font-geist-mono), monospace"
          >
            {timecode}
          </text>
        </g>
      )}
    </svg>
  );
}
