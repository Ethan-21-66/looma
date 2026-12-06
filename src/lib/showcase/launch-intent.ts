export const MAX_SHOWCASE_PROMPT_LENGTH = 2000;

export const ALLOWED_LAUNCH_MODES = [
  'chat',
  'compare',
  'studio',
  'canvas',
] as const;

export type ShowcaseLaunchMode = (typeof ALLOWED_LAUNCH_MODES)[number];

export interface WorkspaceLaunchIntent {
  mode: ShowcaseLaunchMode;
  prompt: string;
  openCanvas: boolean;
  fromShowcase: boolean;
  startTour: boolean;
  /** Launch contract invariant: Showcase handoff ALWAYS prefills only, never auto-sends. */
  autoSend: false;
}

const PENDING_INTENT_STORAGE_KEY = 'looma-showcase-pending-launch-intent';

export function isShowcaseLaunchMode(value: unknown): value is ShowcaseLaunchMode {
  return (
    typeof value === 'string' &&
    (ALLOWED_LAUNCH_MODES as readonly string[]).includes(value)
  );
}

/**
 * Strips non-printable control characters (preserving tabs/newlines), trims
 * outer whitespace, and caps length strictly to MAX_SHOWCASE_PROMPT_LENGTH.
 */
export function sanitizeShowcasePrompt(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  // Remove NUL and ASCII C0/C1 control chars except \t (0x09) and \n (0x0A)
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
    .trim();
  if (cleaned.length <= MAX_SHOWCASE_PROMPT_LENGTH) {
    return cleaned;
  }
  return cleaned.slice(0, MAX_SHOWCASE_PROMPT_LENGTH).trimEnd();
}

export function buildWorkspaceLaunchUrl(params: {
  mode: ShowcaseLaunchMode;
  prompt: string;
  from?: 'showcase';
}): string {
  const safeMode: ShowcaseLaunchMode = isShowcaseLaunchMode(params.mode)
    ? params.mode
    : 'chat';
  const safePrompt = sanitizeShowcasePrompt(params.prompt);
  const query = new URLSearchParams();
  query.set('mode', safeMode);
  if (safePrompt) {
    query.set('prompt', safePrompt);
  }
  query.set('from', params.from ?? 'showcase');
  return `/workspace?${query.toString()}`;
}

export function parseWorkspaceLaunchIntent(
  search: string | URLSearchParams
): WorkspaceLaunchIntent | null {
  const params =
    typeof search === 'string' ? new URLSearchParams(search) : search;

  const rawMode = params.get('mode');
  const rawPrompt = params.get('prompt');
  const rawCanvas = params.get('canvas');
  const rawFrom = params.get('from');
  const rawTour = params.get('tour');

  const hasAnyIntent = Boolean(
    rawMode || rawPrompt || rawCanvas === '1' || rawFrom === 'showcase' || rawTour === '1'
  );
  if (!hasAnyIntent) return null;

  const mode: ShowcaseLaunchMode = isShowcaseLaunchMode(rawMode)
    ? rawMode
    : 'chat';
  const prompt = sanitizeShowcasePrompt(rawPrompt);
  const openCanvas = mode === 'canvas' || rawCanvas === '1';

  return {
    mode,
    prompt,
    openCanvas,
    fromShowcase: rawFrom === 'showcase',
    startTour: rawTour === '1',
    autoSend: false,
  };
}

export function savePendingLaunchIntent(intent: WorkspaceLaunchIntent): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      PENDING_INTENT_STORAGE_KEY,
      JSON.stringify({
        mode: intent.mode,
        prompt: sanitizeShowcasePrompt(intent.prompt),
        openCanvas: intent.openCanvas,
        fromShowcase: intent.fromShowcase,
        savedAt: Date.now(),
      })
    );
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function readPendingLaunchIntent(): WorkspaceLaunchIntent | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_INTENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      mode?: unknown;
      prompt?: unknown;
      openCanvas?: unknown;
      fromShowcase?: unknown;
      savedAt?: unknown;
    };
    // Expire pending intents after 15 minutes
    if (
      typeof parsed.savedAt === 'number' &&
      Date.now() - parsed.savedAt > 15 * 60 * 1000
    ) {
      window.sessionStorage.removeItem(PENDING_INTENT_STORAGE_KEY);
      return null;
    }
    const mode: ShowcaseLaunchMode = isShowcaseLaunchMode(parsed.mode)
      ? parsed.mode
      : 'chat';
    const prompt = sanitizeShowcasePrompt(
      typeof parsed.prompt === 'string' ? parsed.prompt : ''
    );
    return {
      mode,
      prompt,
      openCanvas: Boolean(parsed.openCanvas) || mode === 'canvas',
      fromShowcase: Boolean(parsed.fromShowcase),
      startTour: false,
      autoSend: false,
    };
  } catch {
    return null;
  }
}

export function clearPendingLaunchIntent(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_INTENT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Validates a Clerk redirect_url so launch intents (/workspace?mode=...&prompt=...&from=showcase)
 * survive sign-in / sign-up redirects safely without permitting open redirects or invalid params.
 */
export function sanitizeClerkRedirectUrl(
  raw: string | null | undefined,
  fallback = '/workspace'
): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  // Reject absolute URLs, protocol-relative URLs, or backslashes
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, 'https://looma.local');
    if (parsed.origin !== 'https://looma.local') return fallback;
    if (parsed.pathname === '/workspace') {
      const intent = parseWorkspaceLaunchIntent(parsed.searchParams);
      if (!intent) return '/workspace';
      if (intent.startTour && !intent.prompt && !parsed.searchParams.has('mode')) {
        return '/workspace?tour=1';
      }
      return buildWorkspaceLaunchUrl({
        mode: intent.mode,
        prompt: intent.prompt,
        from: intent.fromShowcase ? 'showcase' : undefined,
      });
    }
    if (
      parsed.pathname === '/studio' ||
      parsed.pathname === '/settings' ||
      parsed.pathname.startsWith('/c/')
    ) {
      return `${parsed.pathname}${parsed.search}`;
    }
    return fallback;
  } catch {
    return fallback;
  }
}
