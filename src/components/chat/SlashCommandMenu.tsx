'use client';

export interface SlashCommandOption {
  cmd: string;
  hint: string;
}

export const SLASH_COMMANDS: SlashCommandOption[] = [
  { cmd: '/compare', hint: 'Run prompt across 2–3 models in parallel' },
  { cmd: '/search', hint: 'Ground answer with live Tavily web citations' },
  { cmd: '/image', hint: 'Generate visual media in Kling Studio' },
  { cmd: '/summarize', hint: 'Distill thread or attached files' },
  { cmd: '/canvas', hint: 'Stream output into Living Canvas' },
];

export function SlashCommandMenu({
  onSelect,
}: {
  onSelect: (cmd: string) => void;
}) {
  return (
    <div className="mb-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-[0_4px_16px_rgba(20,20,19,0.08)] dark:shadow-[0_6px_24px_rgba(0,0,0,0.45)]">
      <p className="px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        Slash Commands
      </p>
      {SLASH_COMMANDS.map((item) => (
        <button
          key={item.cmd}
          type="button"
          onClick={() => onSelect(item.cmd)}
          className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-subtle)]"
        >
          <span className="font-mono font-semibold text-[var(--accent-primary)]">
            {item.cmd}
          </span>
          <span className="text-[var(--text-secondary)]">{item.hint}</span>
        </button>
      ))}
    </div>
  );
}
