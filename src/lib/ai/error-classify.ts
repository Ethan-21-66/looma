export type ClassifiedErrorKind =
  | 'network'
  | 'auth_required'
  | 'auth_invalid'
  | 'quota_exceeded'
  | 'content_filter'
  | 'rate_limit'
  | 'unknown';

export interface ClassifiedErrorInfo {
  kind: ClassifiedErrorKind;
  title: string;
  description: string;
  retryAfterSeconds?: number;
  suggestKeys?: boolean;
  suggestRetry?: boolean;
  suggestSwitchModel?: boolean;
}

export function classifyStreamError(rawMessage?: string | null): ClassifiedErrorInfo {
  const raw = (rawMessage ?? '').trim();
  const lower = raw.toLowerCase();

  if (
    /\b429\b|rate[_ -]?limit|too many requests|requests per min|retry after/i.test(
      raw
    )
  ) {
    const secMatch = raw.match(/(?:retry[- ]after|wait|in)\s*:?\s*(\d+)\s*s?/i);
    const retryAfterSeconds = secMatch ? Math.min(300, Math.max(5, Number(secMatch[1]))) : 30;
    return {
      kind: 'rate_limit',
      title: 'Provider Rate Limit Reached',
      description:
        raw || 'Too many requests sent in a short window. Retrying automatically after cooldown or switch models.',
      retryAfterSeconds,
      suggestRetry: true,
      suggestSwitchModel: true,
    };
  }

  if (
    lower === 'unauthorized' ||
    /\bauth_required\b|sign in required|sign in to looma/i.test(lower)
  ) {
    return {
      kind: 'auth_required',
      title: 'Sign in required',
      description:
        'Sign in to Looma to run requests, save BYOK keys, and persist threads.',
      suggestKeys: false,
      suggestRetry: false,
    };
  }

  if (
    /\b(401|403)\b|invalid[_ -]?api[_ -]?key|unauthorized|authentication failed|expired key|incorrect api key/i.test(
      lower
    )
  ) {
    return {
      kind: 'auth_invalid',
      title: 'API Key Invalid or Expired',
      description:
        'Your provider rejected the configured API key. Update or re-verify your key in Settings → Keys.',
      suggestKeys: true,
      suggestRetry: false,
    };
  }

  if (
    /\b402\b|insufficient_quota|quota exceeded|billing|credit balance|exceeded your current quota|out of credits/i.test(
      lower
    )
  ) {
    return {
      kind: 'quota_exceeded',
      title: 'Provider Quota / Credits Exceeded',
      description:
        'This provider account has reached its billing limit or credit cap. Switch to another model or top up credits.',
      suggestKeys: true,
      suggestSwitchModel: true,
    };
  }

  if (
    /content[_ -]?filter|safety|blocked by|policy violation|recitation|prohibited_content/i.test(
      lower
    )
  ) {
    return {
      kind: 'content_filter',
      title: 'Blocked by Safety / Content Filter',
      description:
        'The provider safety filter declined this prompt or response. Rephrase the request or switch models.',
      suggestSwitchModel: true,
      suggestRetry: true,
    };
  }

  if (
    /failed to fetch|networkerror|network error|econnreset|econnrefused|etimedout|offline|connection lost/i.test(
      lower
    )
  ) {
    return {
      kind: 'network',
      title: 'Connection Interrupted',
      description:
        'Unable to reach Looma or the AI provider. Check your internet connection and retry.',
      suggestRetry: true,
    };
  }

  return {
    kind: 'unknown',
    title: 'Request Failed',
    description: raw || 'An unexpected error interrupted this response.',
    suggestRetry: true,
    suggestKeys: true,
  };
}
