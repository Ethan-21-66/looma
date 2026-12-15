'use client';

import { useSyncExternalStore } from 'react';

const emptySubscribe = () => () => {};

function detectIsApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return true;
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const platform =
    nav.userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent ||
    '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/**
 * Hydration-safe OS modifier key hook:
 * returns '⌘' on macOS/iOS (Safari/Chrome) and 'Ctrl+' on Windows/Linux (Chrome/Edge).
 */
export function useModifierKey() {
  const isApple = useSyncExternalStore(
    emptySubscribe,
    detectIsApplePlatform,
    () => true
  );

  const modKey = isApple ? '⌘' : 'Ctrl';
  const formatShortcut = (key: string) =>
    isApple ? `⌘${key}` : `Ctrl+${key}`;

  return {
    isApple,
    modKey,
    formatShortcut,
  };
}
