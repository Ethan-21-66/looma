# Looma Showcase Design & Motion System Tokens

Single source of truth: [`src/app/globals.css`](../src/app/globals.css)

## 1. Surface Depths & Hairlines

| Token | Warm Studio Paper (`:root`) | Obsidian Studio (`.dark`) | Role |
| --- | --- | --- | --- |
| `--surface-0` (`--bg-canvas`) | `#F6F5F0` | `#0A0B0D` | Primary canvas |
| `--surface-1` (`--bg-surface`) | `#FFFFFF` | `#111317` | Card / panel sheet |
| `--surface-2` (`--bg-subtle`) | `#EFECE6` | `#181B20` | Recessed well / input / code pill |
| `--border-hairline` | `rgba(20, 20, 19, 0.14)` | `rgba(243, 242, 238, 0.10)` | `1px` architectural hairline |
| `--border-strong` | `rgba(20, 20, 19, 0.28)` | `rgba(243, 242, 238, 0.20)` | Primary bezel / control outline |
| `--border-hover` | `rgba(20, 20, 19, 0.42)` | `rgba(243, 242, 238, 0.36)` | Fine-pointer button hover border |
| `--rim-highlight` | `rgba(224, 68, 34, 0.58)` | `rgba(255, 86, 48, 0.72)` | `1px` card border-rim `--mx`/`--my` highlight |

## 2. Ink & Signal Vermilion

| Token | Warm Studio Paper (`:root`) | Obsidian Studio (`.dark`) | Role |
| --- | --- | --- | --- |
| `--text-primary` | `#141413` | `#F3F2EE` | Display & headings |
| `--text-secondary` | `#43423E` | `#C6C4BC` | Body copy (`62ch`, `1.58` leading) |
| `--text-muted` | `#56544E` | `#9E9C94` | Mono micro-labels (`tabular-nums`) |
| `--accent-primary` | `#E04422` | `#FF5630` | Brand accent / focus ring / graphic lines |
| `--accent-text` | `#C2371A` | `#FF5630` | Normal-size WCAG AA accent text (`>= 4.62:1`) |
| `--accent-fill-strong` | `#C2371A` | `#FF5630` | Primary button fill (`>= 5.45:1` with `--accent-ink`) |
| `--accent-ink` | `#FFFFFF` | `#0A0B0D` | Primary button text |
| `--status-live` | `#15803D` | `#22C55E` | Live / verified status |

## 3. Radii, Grid, Measure & Vertical Rhythm

| Token | Value | Role |
| --- | --- | --- |
| `--radius-control` | `8px` | Buttons, inputs, tabs, chips |
| `--radius-panel` | `12px` | Cards, console stages, drawers |
| `--space-unit` | `8px` | Base spacing grid |
| `--container-max` | `1160px` | Shared max width across nav, sections, footer |
| `--measure-body` | `62ch` | Readable paragraph measure |
| `--leading-body` | `1.58` | Body copy line-height (`1.5–1.65`) |
| `--rhythm-tight` | `96px` | Core workflow section cadence (`02–05`) |
| `--rhythm-base` | `128px` | Section transitions (`Hero → 02`, `05 → 06`) |
| `--rhythm-wide` | `160px` | Climax transition (`06 → 07 Live Console Preview`) |

## 4. Motion Tokens & Primitives

| Token / Utility | Value | Role |
| --- | --- | --- |
| `--dur-fast` | `120ms` | Button press (`scale(0.98)`), hover border, rim fade |
| `--dur-base` | `240ms` | Card lift (`<= 2px`), micro state changes |
| `--dur-slow` | `480ms` | `1px` divider draw-in (`scaleX`), scroll reveal (`opacity` + `translateY <= 16px`) |
| `--dur-hero` | `800ms` | Line-masked display headline reveal (`translateY(100%) → 0`) |
| `--ease-enter` | `cubic-bezier(0.22, 1, 0.36, 1)` | Entrances & reveals |
| `--ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` | Exits & fades |
| `--ease-spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | Fine-pointer interactive buttons |
| `<IndexLabelDecode />` | `< 320ms` (`280ms`) | First-entry mono decode on section eyebrows & index labels only |
| `subscribeRaf` | Single shared rAF loop | Drives `WeaveCanvas`, `DemoProvider`, `ShowcaseHeroDemo`, fine-pointer primitives, and index decode |
