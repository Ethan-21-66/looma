export { cn } from "cn"

/**
 * Truncate text at a whole-word boundary with an ellipsis so sidebar titles
 * never get cut mid-word.
 */
export function truncateOnWordBoundary(
  text: string,
  maxLength = 56
): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return 'New Conversation';
  if (normalized.length <= maxLength) return normalized;

  const sliced = normalized.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(' ');
  const boundary = lastSpace >= Math.floor(maxLength * 0.45) ? sliced.slice(0, lastSpace) : sliced;
  return `${boundary.replace(/[,.;:!?\-–—]+$/, '').trim()}…`;
}

/**
 * Middle-truncate long filenames while preserving both the start and the file
 * extension (e.g. "Project_Report_APA…Bengaluru.pdf").
 */
export function middleTruncateFilename(
  name: string,
  maxLength = 34
): string {
  const clean = name.trim();
  if (clean.length <= maxLength) return clean;

  const dotIdx = clean.lastIndexOf('.');
  const hasExt = dotIdx > 0 && clean.length - dotIdx <= 8;
  const ext = hasExt ? clean.slice(dotIdx) : '';
  const stem = hasExt ? clean.slice(0, dotIdx) : clean;

  const available = Math.max(8, maxLength - ext.length - 1);
  const headLen = Math.ceil(available * 0.62);
  const tailLen = Math.max(3, available - headLen);

  return `${stem.slice(0, headLen)}…${stem.slice(-tailLen)}${ext}`;
}

/**
 * Safari- and Chrome-safe clipboard copy helper.
 * Falls back to a hidden textarea + execCommand('copy') when Safari expires
 * navigator.clipboard user-gesture activation across async fetches.
 */
export async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy execCommand fallback for Safari async-gesture expiry
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}
