import { Fragment } from 'react';
import { MODEL_CATALOG } from '@/lib/ai/registry';
import type { AIProvider } from '@/types/ai';

const PROVIDER_DISPLAY: Array<{ id: AIProvider; label: string }> = [
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'groq', label: 'Groq' },
  { id: 'cohere', label: 'Cohere' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'kling', label: 'Kling' },
];

function ProviderMonoMark({ provider }: { provider: AIProvider }) {
  switch (provider) {
    case 'gemini':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="size-3.5 shrink-0 text-[var(--text-secondary)]"
        >
          <path
            d="M12 2.5C12 7.75 16.25 12 21.5 12C16.25 12 12 16.25 12 21.5C12 16.25 7.75 12 2.5 12C7.75 12 12 7.75 12 2.5Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'groq':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="size-3.5 shrink-0 text-[var(--text-secondary)]"
        >
          <circle
            cx="12"
            cy="12"
            r="8.5"
            stroke="currentColor"
            strokeWidth="2"
          />
          <path
            d="M12 7.5V12H16"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'cohere':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="size-3.5 shrink-0 text-[var(--text-secondary)]"
        >
          <rect
            x="3"
            y="5.5"
            width="11.5"
            height="5.5"
            rx="2.75"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <circle cx="18.5" cy="8.25" r="2.25" fill="currentColor" />
          <rect
            x="3"
            y="13.5"
            width="12"
            height="5"
            rx="2.5"
            fill="currentColor"
          />
          <circle cx="18.75" cy="16" r="2" fill="currentColor" />
        </svg>
      );
    case 'openrouter':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="size-3.5 shrink-0 text-[var(--text-secondary)]"
        >
          <path
            d="M4.5 12H10L14 6.5H19.5M14 17.5H19.5M10 12L14 17.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="4.5" cy="12" r="1.75" fill="currentColor" />
          <circle cx="19.5" cy="6.5" r="1.75" fill="currentColor" />
          <circle cx="19.5" cy="17.5" r="1.75" fill="currentColor" />
        </svg>
      );
    case 'kling':
    default:
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="size-3.5 shrink-0 text-[var(--text-secondary)]"
        >
          <rect
            x="3.5"
            y="5.5"
            width="17"
            height="13"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <path d="M10.2 9.4L15.4 12L10.2 14.6V9.4Z" fill="currentColor" />
        </svg>
      );
  }
}

export function getVerifiedProviderSummary() {
  const liveModels = MODEL_CATALOG.filter((m) => !m.isAutoRoute);
  const presentProviders = new Set(liveModels.map((m) => m.provider));
  const providers = PROVIDER_DISPLAY.filter((p) => presentProviders.has(p.id));
  return {
    providers,
    liveModelCount: liveModels.length,
  };
}

/**
 * Verified Provider Strip — 1px hairline band directly beneath the Hero preview frame.
 * Derives providers and live model count directly from MODEL_CATALOG (zero hardcoding).
 */
export function VerifiedProviderStrip() {
  const { providers, liveModelCount } = getVerifiedProviderSummary();

  return (
    <div
      role="region"
      data-testid="verified-provider-strip"
      data-readable="true"
      aria-label="Verified live model providers"
      className="mx-auto mt-6 flex w-full max-w-[920px] flex-wrap items-center justify-center gap-x-3 gap-y-2 border-y border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 px-3 py-3 font-mono text-xs text-[var(--text-secondary)]"
    >
      <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5">
        {providers.map((provider, idx) => (
          <Fragment key={provider.id}>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[var(--text-primary)]">
              <ProviderMonoMark provider={provider.id} />
              <span>{provider.label}</span>
            </span>
            {idx < providers.length - 1 && (
              <span aria-hidden="true" className="text-[var(--text-muted)]">
                ·
              </span>
            )}
          </Fragment>
        ))}
      </div>

      <span aria-hidden="true" className="hidden text-[var(--text-muted)] sm:inline">
        —
      </span>

      <span
        data-testid="verified-model-count"
        className="whitespace-nowrap font-semibold tabular-nums text-[var(--text-primary)]"
      >
        {liveModelCount} live models
      </span>
    </div>
  );
}
