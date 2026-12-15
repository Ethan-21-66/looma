'use client';

import { Keyboard } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useModifierKey } from '@/hooks/useModifierKey';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

interface ShortcutItem {
  keys: string[];
  description: string;
}

const SHORTCUT_GROUPS: Array<{ title: string; items: ShortcutItem[] }> = [
  {
    title: 'Navigation & Search',
    items: [
      { keys: ['MOD', 'K'], description: 'Open Global Search & Command Palette' },
      { keys: ['MOD', 'N'], description: 'Start a new conversation thread' },
      { keys: ['MOD', '\\'], description: 'Collapse or expand left sidebar' },
      { keys: ['MOD', 'F'], description: 'Focus full-content sidebar search' },
      { keys: ['?'], description: 'Open this Keyboard Shortcuts reference' },
    ],
  },
  {
    title: 'Chat & Composer',
    items: [
      { keys: ['Enter'], description: 'Send message or execute selected command' },
      { keys: ['Shift', 'Enter'], description: 'Insert newline inside prompt' },
      { keys: ['/'], description: 'Open Slash Commands & Prompt Presets' },
      { keys: ['@'], description: 'Mention a specific AI model inline' },
      { keys: ['↑', '↓'], description: 'Cycle recent prompt history (when empty)' },
    ],
  },
  {
    title: 'Command Palette & Modals',
    items: [
      { keys: ['↑', '↓'], description: 'Move selection highlight through results' },
      { keys: ['Enter'], description: 'Run highlighted action or open result' },
      { keys: ['Esc'], description: 'Close dialogs, popovers, or drawers' },
    ],
  },
];

export function KeyboardShortcutsModal() {
  const { modKey } = useModifierKey();
  const isShortcutsModalOpen = useWorkspaceStore(
    (s) => s.isShortcutsModalOpen
  );
  const setShortcutsModalOpen = useWorkspaceStore(
    (s) => s.setShortcutsModalOpen
  );

  return (
    <Dialog open={isShortcutsModalOpen} onOpenChange={setShortcutsModalOpen}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Keyboard className="size-4 text-[var(--accent-primary)]" />
            Keyboard Shortcuts
          </DialogTitle>
          <DialogDescription>
            Fast keyboard-first controls across Looma chat, compare, canvas, and search.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 space-y-4">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {group.title}
              </h3>
              <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40">
                {group.items.map((item) => (
                  <div
                    key={item.description}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <span className="text-[var(--text-primary)]">
                      {item.description}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.keys.map((rawKeyLabel) => {
                        const keyLabel = rawKeyLabel === 'MOD' ? modKey : rawKeyLabel;
                        return (
                          <kbd
                            key={`${item.description}-${rawKeyLabel}`}
                            className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-primary)] shadow-[0_1px_0_var(--border-hairline)]"
                          >
                            {keyLabel}
                          </kbd>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
