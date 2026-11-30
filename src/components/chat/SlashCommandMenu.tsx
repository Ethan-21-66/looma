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
    <div className="mb-2 rounded-xl border border-border bg-popover p-1.5 shadow-lg">
      <p className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
        Slash Commands
      </p>
      {SLASH_COMMANDS.map((item) => (
        <button
          key={item.cmd}
          type="button"
          onClick={() => onSelect(item.cmd)}
          className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <span className="font-mono font-semibold text-primary">
            {item.cmd}
          </span>
          <span className="text-muted-foreground">{item.hint}</span>
        </button>
      ))}
    </div>
  );
}
