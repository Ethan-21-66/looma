'use client';

import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export interface SlashCommandOption {
  cmd: string;
  hint: string;
}

export const SLASH_COMMANDS: SlashCommandOption[] = [
  { cmd: '/compare', hint: 'Run prompt across up to 4 models in parallel' },
  { cmd: '/summarize', hint: 'Distill thread or attached files' },
  { cmd: '/canvas', hint: 'Stream output into Living Canvas' },
  { cmd: '/translate', hint: 'Translate text accurately into a target language' },
  { cmd: '/explain', hint: 'Break down code or concepts step-by-step' },
  { cmd: '/search', hint: 'Ground answer with live Tavily web citations' },
  { cmd: '/image', hint: 'Generate visual media in Kling Studio' },
];

function fuzzyMatch(query: string, target: string): boolean {
  const cleanQ = query.replace(/^\//, '').trim().toLowerCase();
  if (!cleanQ) return true;
  const hay = target.toLowerCase();
  if (hay.includes(cleanQ)) return true;

  let qi = 0;
  for (let i = 0; i < hay.length && qi < cleanQ.length; i += 1) {
    if (hay[i] === cleanQ[qi]) {
      qi += 1;
    }
  }
  return qi === cleanQ.length;
}

export function getFilteredSlashCommands(
  query = '',
  customCommands: SlashCommandOption[] = []
): SlashCommandOption[] {
  const seen = new Set(SLASH_COMMANDS.map((s) => s.cmd));
  const merged = [
    ...SLASH_COMMANDS,
    ...customCommands.filter((c) => !seen.has(c.cmd)),
  ];
  return merged.filter(
    (item) =>
      fuzzyMatch(query, item.cmd.slice(1)) || fuzzyMatch(query, item.hint)
  );
}

export function SlashCommandMenu({
  query = '',
  selectedIndex = 0,
  onSelect,
}: {
  query?: string;
  selectedIndex?: number;
  onSelect: (cmd: string) => void;
}) {
  const promptPresets = useWorkspaceStore((s) => s.promptPresets);
  const presetOptions: SlashCommandOption[] = (promptPresets ?? []).map((p) => ({
    cmd: p.command,
    hint: p.title,
  }));
  const matches = getFilteredSlashCommands(query, presetOptions);
  if (matches.length === 0) return null;

  return (
    <div
      id="composer-slash-listbox"
      role="listbox"
      aria-label="Slash commands"
      className="relative z-40 mb-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 opacity-100 shadow-[var(--shadow-popover,0_12px_36px_-6px_rgba(20,20,19,0.2))]"
    >
      <p className="px-2 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        Slash Commands
      </p>
      {matches.map((item, idx) => {
        const active = idx === selectedIndex;
        return (
          <button
            id={`composer-slash-option-${idx}`}
            key={item.cmd}
            type="button"
            role="option"
            aria-selected={active}
            onClick={() => onSelect(item.cmd)}
            className={cn(
              'flex w-full items-center justify-between gap-3 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors',
              active
                ? 'border-[var(--accent-primary)]/40 bg-[var(--bg-subtle)]'
                : 'border-transparent hover:bg-[var(--bg-subtle)]'
            )}
          >
            <span className="font-mono font-semibold text-[var(--accent-primary)]">
              {item.cmd}
            </span>
            <span className="truncate text-[var(--text-secondary)]">
              {item.hint}
            </span>
          </button>
        );
      })}
    </div>
  );
}
