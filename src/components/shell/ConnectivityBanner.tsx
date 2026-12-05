'use client';

import { useState, useSyncExternalStore } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HealthResponseSchema } from '@/lib/api/contracts';

const subscribeOnline = (callback: () => void) => {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
};

export function ConnectivityBanner() {
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    () => (typeof navigator !== 'undefined' ? navigator.onLine : true),
    () => true
  );
  const [rechecking, setRechecking] = useState(false);
  const [serverUnreachable, setServerUnreachable] = useState(false);

  const handleRecheck = async () => {
    setRechecking(true);
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const data: unknown = await res.json().catch(() => null);
      const parsed = HealthResponseSchema.safeParse(data);
      setServerUnreachable(!res.ok || (parsed.success && !parsed.data.ok));
    } catch {
      setServerUnreachable(true);
    } finally {
      setRechecking(false);
    }
  };

  if (isOnline && !serverUnreachable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/12 px-4 py-2 text-xs text-amber-800 dark:text-amber-200"
    >
      <div className="flex items-center gap-2">
        <WifiOff className="size-3.5 shrink-0" />
        <span className="font-medium">
          {!isOnline
            ? 'You are offline — Reconnecting when network returns. Cached workspace data remains readable.'
            : 'Server connection interrupted — Retrying workspace sync.'}
        </span>
      </div>
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={rechecking}
        onClick={() => void handleRecheck()}
        className="h-7 gap-1 border-amber-500/40 bg-[var(--bg-surface)] text-[11px] text-amber-800 dark:text-amber-200"
      >
        <RefreshCw className={`size-3 ${rechecking ? 'animate-spin' : ''}`} />
        {rechecking ? 'Checking…' : 'Reconnect'}
      </Button>
    </div>
  );
}
