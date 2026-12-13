'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Compass, Keyboard, Search } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AppearanceTab } from '@/components/settings/AppearanceTab';
import { GeneralTab } from '@/components/settings/GeneralTab';
import { ModelsTab } from '@/components/settings/ModelsTab';
import { PrivacyBudgetTab } from '@/components/settings/PrivacyBudgetTab';
import { UsageDashboardTab } from '@/components/settings/UsageDashboardTab';
import { type KeySummary, VaultTab } from '@/components/settings/VaultTab';
import {
  isClerkSessionSignedIn,
  subscribeClerkSessionChange,
  useWorkspaceStore,
} from '@/stores/useWorkspaceStore';
import type { ApiKeyProvider } from '@/types/database';

type SettingsTabId =
  | 'general'
  | 'models'
  | 'keys'
  | 'usage'
  | 'appearance'
  | 'data-privacy'
  | 'shortcuts';

const SETTINGS_TABS: Array<{ id: SettingsTabId; label: string; keywords: string }> = [
  { id: 'general', label: 'General', keywords: 'health database presets prompt slash tour demo' },
  { id: 'models', label: 'Models', keywords: 'default orchestrator custom ollama openrouter live' },
  { id: 'keys', label: 'Keys', keywords: 'api byok aes-256-gcm gemini openai anthropic kling tavily test' },
  { id: 'usage', label: 'Usage', keywords: 'cost tokens daily monthly spend budget alert csv' },
  { id: 'appearance', label: 'Appearance', keywords: 'dark light theme ambient motion reduced tour' },
  {
    id: 'data-privacy',
    label: 'Data & Privacy',
    keywords: 'privacy mode ephemeral incognito history retention routing policy budget cap export json delete summarize compress',
  },
  { id: 'shortcuts', label: 'Shortcuts', keywords: 'keyboard hotkeys cmd k n f ?' },
];

const SHORTCUT_ITEMS: Array<[string, string]> = [
  ['⌘K / Ctrl+K', 'Open Global Search & Command Palette'],
  ['?', 'Open Keyboard Shortcuts Modal'],
  ['⌘N / Ctrl+N', 'Start New Conversation'],
  ['⌘\\ / Ctrl+\\', 'Collapse / Expand Left Sidebar'],
  ['⌘F / Ctrl+F', 'Focus Full-Content Sidebar Search'],
  ['Enter / Shift+Enter', 'Send Message / Insert Newline'],
];

function SettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTabParam = searchParams.get('tab');
  const initialTabParam: SettingsTabId | null =
    rawTabParam === 'data' || rawTabParam === 'privacy'
      ? 'data-privacy'
      : (rawTabParam as SettingsTabId | null);

  const [selectedTab, setSelectedTab] = useState<SettingsTabId>(
    SETTINGS_TABS.some((t) => t.id === initialTabParam) ? initialTabParam! : 'general'
  );
  const [settingsSearch, setSettingsSearch] = useState('');
  const [savedKeys, setSavedKeys] = useState<Record<string, KeySummary>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const {
    setShortcutsModalOpen,
    refreshModelsAndProviders,
    fetchLiveModels,
    startFeatureTour,
  } = useWorkspaceStore(
    useShallow((s) => ({
      setShortcutsModalOpen: s.setShortcutsModalOpen,
      refreshModelsAndProviders: s.refreshModelsAndProviders,
      fetchLiveModels: s.fetchLiveModels,
      startFeatureTour: s.startFeatureTour,
    }))
  );

  useEffect(() => {
    let active = true;
    const loadSignedInKeys = () => {
      if (!isClerkSessionSignedIn()) return;
      fetch('/api/keys')
        .then((res) => (res.ok ? (res.json() as Promise<{ keys?: KeySummary[] }>) : { keys: [] }))
        .then((data) => {
          if (!active || !data.keys) return;
          const map: Record<string, KeySummary> = {};
          for (const item of data.keys) map[item.provider] = item;
          setSavedKeys(map);
        })
        .catch(() => {});
      void refreshModelsAndProviders();
      void fetchLiveModels();
    };

    loadSignedInKeys();
    const unsubAuth = subscribeClerkSessionChange((signedIn) => {
      if (signedIn && active) loadSignedInKeys();
    });
    return () => {
      active = false;
      unsubAuth();
    };
  }, [fetchLiveModels, refreshModelsAndProviders]);

  const handleKeySaved = (provider: ApiKeyProvider, summary: KeySummary) => {
    setSavedKeys((prev) => ({ ...prev, [provider]: summary }));
  };

  const handleKeyDeleted = (provider: ApiKeyProvider) => {
    setSavedKeys((prev) => {
      const next = { ...prev };
      delete next[provider];
      return next;
    });
  };

  const matchingTabs = useMemo(() => {
    const q = settingsSearch.trim().toLowerCase();
    if (!q) return new Set<SettingsTabId>([selectedTab]);
    const matched = new Set<SettingsTabId>();
    for (const t of SETTINGS_TABS) {
      if (t.label.toLowerCase().includes(q) || t.keywords.toLowerCase().includes(q)) {
        matched.add(t.id);
      }
    }
    return matched.size > 0 ? matched : new Set<SettingsTabId>(SETTINGS_TABS.map((t) => t.id));
  }, [settingsSearch, selectedTab]);

  const showSection = (tabId: SettingsTabId) => matchingTabs.has(tabId);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] tabular-nums text-[var(--text-muted)]">
            CONSOLE · CONFIGURATION
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Workspace Settings &amp; BYOK
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage keys, models, prompt presets, spend budgets, privacy, and shortcuts.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            router.push('/workspace');
            startFeatureTour(0);
          }}
          className="min-h-[44px] gap-1.5 text-xs sm:min-h-[34px]"
        >
          <Compass className="size-3.5 text-[var(--accent-primary)]" />
          Replay Feature Tour
        </Button>
      </div>

      {/* Search + Navigation Tabs */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <Input
            value={settingsSearch}
            onChange={(e) => setSettingsSearch(e.target.value)}
            placeholder="Search settings (e.g., AES-256, budget, privacy, presets, motion)..."
            aria-label="Search settings"
            className="h-10 bg-[var(--bg-surface)] pl-9 text-xs sm:h-9"
          />
        </div>

        <nav
          role="tablist"
          aria-label="Settings sections"
          className="flex flex-wrap gap-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1"
        >
          {SETTINGS_TABS.map((tab) => {
            const active = selectedTab === tab.id && !settingsSearch.trim();
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSettingsSearch('');
                  setSelectedTab(tab.id);
                }}
                className={cn(
                  'min-h-[44px] rounded-md px-3 py-1 text-xs font-medium transition-colors sm:min-h-[34px]',
                  active
                    ? 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      {showSection('general') && (
        <GeneralTab hasSavedKeys={Object.keys(savedKeys).length > 0} />
      )}
      {showSection('appearance') && <AppearanceTab />}
      {showSection('models') && <ModelsTab nowMs={nowMs} />}
      {showSection('keys') && (
        <VaultTab
          savedKeys={savedKeys}
          onKeySaved={handleKeySaved}
          onKeyDeleted={handleKeyDeleted}
          nowMs={nowMs}
          onTouchNowMs={() => setNowMs(Date.now())}
        />
      )}
      {showSection('usage') && (
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
          <UsageDashboardTab />
        </section>
      )}
      {showSection('data-privacy') && <PrivacyBudgetTab />}

      {showSection('shortcuts') && (
        <section className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Keyboard className="size-4 text-[var(--accent-primary)]" />
              <h2 className="text-sm font-semibold">Keyboard Shortcuts</h2>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShortcutsModalOpen(true)}
              className="gap-1.5 text-xs"
            >
              Open Shortcuts Sheet (?)
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {SHORTCUT_ITEMS.map(([shortcut, desc]) => (
              <div
                key={shortcut}
                className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3 py-2 text-xs"
              >
                <span className="text-[var(--text-secondary)]">{desc}</span>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
                  {shortcut}
                </kbd>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-4xl flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
          Loading settings...
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
