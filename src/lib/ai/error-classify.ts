export type ClassifiedErrorKind =
  | 'network'
  | 'auth_required'
  | 'auth_invalid'
  | 'quota_exceeded'
  | 'content_filter'
  | 'rate_limit'
  | 'timeout'
  | 'upstream_5xx'
  | 'unknown';

export interface ClassifiedErrorInfo {
  kind: ClassifiedErrorKind;
  code: string;
  title: string;
  description: string;
  rawDetails?: string;
  retryAfterSeconds?: number;
  suggestKeys?: boolean;
  suggestRetry?: boolean;
  suggestSwitchModel?: boolean;
}

export interface ParsedErrorDetails {
  code: string;
  plainSummary: string;
  rawDetails: string;
}

/**
 * Defensively unwrap double-encoded JSON error strings returned by upstream
 * AI providers (e.g. `{"error":{"message":"{\n \"error\": ..."}}`) so
 * user-facing UI never contains `{`, `\n`, or stack traces.
 */
export function parseRawErrorMessage(rawMessage?: string | null): ParsedErrorDetails {
  const raw = (rawMessage ?? '').trim();
  if (!raw) {
    return {
      code: 'UNKNOWN',
      plainSummary: 'An unexpected error interrupted this response.',
      rawDetails: '',
    };
  }

  let extractedMessage = raw;
  let extractedCode = '';

  const tryExtractFromJson = (input: string): { msg?: string; code?: string } | null => {
    const firstBrace = input.indexOf('{');
    const lastBrace = input.lastIndexOf('}');
    if (firstBrace === -1 || lastBrace <= firstBrace) return null;
    try {
      const parsed = JSON.parse(input.slice(firstBrace, lastBrace + 1)) as Record<
        string,
        unknown
      >;
      const errObj =
        parsed && typeof parsed.error === 'object' && parsed.error !== null
          ? (parsed.error as Record<string, unknown>)
          : parsed;
      const msg =
        typeof errObj.message === 'string'
          ? errObj.message
          : typeof parsed.message === 'string'
            ? parsed.message
            : undefined;
      const codeVal = errObj.code ?? errObj.status ?? parsed.code ?? parsed.status;
      const code =
        typeof codeVal === 'number' || typeof codeVal === 'string'
          ? String(codeVal)
          : undefined;
      return { msg, code };
    } catch {
      return null;
    }
  };

  // First JSON parse pass
  const pass1 = tryExtractFromJson(raw);
  if (pass1) {
    if (pass1.code) extractedCode = pass1.code;
    if (pass1.msg) {
      extractedMessage = pass1.msg;
      // Second JSON parse pass for double-encoded `error.message`
      const pass2 = tryExtractFromJson(pass1.msg);
      if (pass2) {
        if (pass2.code) extractedCode = pass2.code;
        if (pass2.msg) extractedMessage = pass2.msg;
      }
    }
  }

  const combined = `${raw} ${extractedMessage} ${extractedCode}`.toLowerCase();

  if (
    /\b429\b|rate[_ -]?limit|too many requests|requests per min|resource[_ ]exhausted/i.test(
      combined
    )
  ) {
    return {
      code: '429',
      plainSummary: 'Rate limited by provider.',
      rawDetails: raw,
    };
  }

  if (
    /\b(401|403)\b|invalid[_ -]?api[_ -]?key|authentication failed|expired key|incorrect api key|permission[_ ]denied/i.test(
      combined
    )
  ) {
    return {
      code: /\b403\b/.test(combined) ? '403' : '401',
      plainSummary: 'Check your API key (BYOK) in Settings.',
      rawDetails: raw,
    };
  }

  if (
    /\b402\b|insufficient_quota|quota exceeded|credit balance|billing|out of credits/i.test(
      combined
    )
  ) {
    return {
      code: '402',
      plainSummary: 'Provider quota or credits exhausted.',
      rawDetails: raw,
    };
  }

  if (
    /timeout|timed out|pre-first-token|etimedout|aborterror/i.test(combined)
  ) {
    return {
      code: 'TIMEOUT',
      plainSummary: 'Provider took too long to respond.',
      rawDetails: raw,
    };
  }

  if (
    /\b5\d\d\b|upstream 5xx|service unavailable|bad gateway|internal server error|overloaded|high demand|econnreset|fetch failed/i.test(
      combined
    )
  ) {
    const statusMatch = combined.match(/\b(500|502|503|504)\b/);
    return {
      code: statusMatch ? statusMatch[1] : '5xx',
      plainSummary: 'Provider temporarily unavailable.',
      rawDetails: raw,
    };
  }

  const cleanLine = stripJsonAndStackTraces(extractedMessage);
  return {
    code: extractedCode || 'ERROR',
    plainSummary: cleanLine || 'An unexpected error interrupted this response.',
    rawDetails: raw,
  };
}

/**
 * Strip braces, escaped newlines, raw newlines, and JS stack frames so no
 * user-facing string ever displays raw JSON or stack traces.
 */
export function stripJsonAndStackTraces(input: string): string {
  const withoutJson = input.replace(/\{[\s\S]*$/g, '').trim();
  const firstLine = withoutJson
    .replace(/\\n/g, ' ')
    .split(/\r?\n/)[0]
    .replace(/\s+at\s+\S+\s*\([^)]*\).*$/i, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s(:—-]+$/, '')
    .trim();
  return firstLine.slice(0, 180);
}

/**
 * Build a clean, plain-language fallback notice for banners and cards.
 * Never includes `{`, `\n`, or stack traces.
 */
export function formatFriendlyFallbackMessage(params: {
  failedModelName: string;
  resolvedModelName: string;
  failureCode?: string;
  rawError?: string;
  restarted?: boolean;
  capabilityWarning?: string;
}): string {
  const parsed = parseRawErrorMessage(params.rawError ?? params.failureCode ?? '');
  const code = (params.failureCode || parsed.code).toUpperCase();

  let core: string;
  if (code === '429' || /429|RATE/i.test(code)) {
    core = `${params.failedModelName} rate limited — switched to ${params.resolvedModelName}`;
  } else if (code === '401' || code === '403' || /AUTH|KEY/i.test(code)) {
    core = `Check your API key (BYOK) for ${params.failedModelName} — switched to ${params.resolvedModelName}`;
  } else if (code === '402' || /QUOTA/i.test(code)) {
    core = `${params.failedModelName} quota exhausted — switched to ${params.resolvedModelName}`;
  } else if (code === 'TIMEOUT' || /TIMEOUT/i.test(code)) {
    core = `${params.failedModelName} took too long — switched to ${params.resolvedModelName}`;
  } else if (/^5\d\d$|5XX|UNAVAILABLE/i.test(code)) {
    core = `${params.failedModelName} temporarily unavailable, switched to ${params.resolvedModelName}`;
  } else {
    core = `${params.failedModelName} unavailable — switched to ${params.resolvedModelName}`;
  }

  const suffixParts: string[] = [];
  if (params.restarted) {
    suffixParts.push('answer restarted');
  }
  if (params.capabilityWarning) {
    suffixParts.push(stripJsonAndStackTraces(params.capabilityWarning));
  }

  return suffixParts.length > 0 ? `${core} (${suffixParts.join('; ')})` : core;
}

/**
 * Build a concise structured fallback reason for the routing pill:
 * e.g. "Fallback · Gemini 4 Hydrogen unavailable (5xx)"
 */
export function formatFallbackRoutingReason(params: {
  failedModelName: string;
  failureCode?: string;
}): string {
  const code = (params.failureCode ?? '5xx').trim();
  if (/429|rate/i.test(code)) {
    return `Fallback · ${params.failedModelName} rate limited (429)`;
  }
  if (/401|403/i.test(code)) {
    return `Fallback · ${params.failedModelName} API key error (${code})`;
  }
  if (/402|quota/i.test(code)) {
    return `Fallback · ${params.failedModelName} quota exceeded (402)`;
  }
  if (/timeout/i.test(code)) {
    return `Fallback · ${params.failedModelName} timed out`;
  }
  const normalizedCode = /^5\d\d$/i.test(code) ? code : '5xx';
  return `Fallback · ${params.failedModelName} unavailable (${normalizedCode})`;
}

export function classifyStreamError(rawMessage?: string | null): ClassifiedErrorInfo {
  const raw = (rawMessage ?? '').trim();
  const parsed = parseRawErrorMessage(raw);
  const lower = raw.toLowerCase();

  if (parsed.code === '429') {
    const secMatch = raw.match(/(?:retry[- ]after|wait|in)\s*:?\s*(\d+)\s*s?/i);
    const retryAfterSeconds = secMatch ? Math.min(300, Math.max(5, Number(secMatch[1]))) : 30;
    return {
      kind: 'rate_limit',
      code: '429',
      title: 'Provider Rate Limit Reached',
      description:
        'Rate limited — too many requests in a short window. Retry after cooldown or switch models.',
      rawDetails: raw,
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
      code: '401',
      title: 'Sign in required',
      description:
        'Sign in to Looma to run requests, save BYOK keys, and persist threads.',
      rawDetails: raw,
      suggestKeys: false,
      suggestRetry: false,
    };
  }

  if (parsed.code === '401' || parsed.code === '403') {
    return {
      kind: 'auth_invalid',
      code: parsed.code,
      title: 'API Key Invalid or Expired',
      description:
        'Check your API key (BYOK) in Settings → Keys and re-verify your provider connection.',
      rawDetails: raw,
      suggestKeys: true,
      suggestRetry: false,
    };
  }

  if (parsed.code === '402') {
    return {
      kind: 'quota_exceeded',
      code: '402',
      title: 'Provider Quota / Credits Exceeded',
      description:
        'This provider account has reached its billing limit or credit cap. Switch models or top up credits.',
      rawDetails: raw,
      suggestKeys: true,
      suggestSwitchModel: true,
    };
  }

  if (parsed.code === 'TIMEOUT') {
    return {
      kind: 'timeout',
      code: 'TIMEOUT',
      title: 'Provider Timed Out',
      description:
        'The provider took too long to respond. Retry or switch to a faster model.',
      rawDetails: raw,
      suggestRetry: true,
      suggestSwitchModel: true,
    };
  }

  if (/^5\d\d$|^5xx$/i.test(parsed.code)) {
    return {
      kind: 'upstream_5xx',
      code: parsed.code,
      title: 'Provider Temporarily Unavailable',
      description:
        'The upstream AI provider returned a temporary server error. Retry in a moment or switch models.',
      rawDetails: raw,
      suggestRetry: true,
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
      code: 'CONTENT_FILTERED',
      title: 'Blocked by Safety / Content Filter',
      description:
        'The provider safety filter declined this prompt or response. Rephrase the request or switch models.',
      rawDetails: raw,
      suggestSwitchModel: true,
      suggestRetry: true,
    };
  }

  if (
    /failed to fetch|networkerror|network error|econnreset|econnrefused|offline|connection lost/i.test(
      lower
    )
  ) {
    return {
      kind: 'network',
      code: 'NETWORK',
      title: 'Connection Interrupted',
      description:
        'Unable to reach Looma or the AI provider. Check your internet connection and retry.',
      rawDetails: raw,
      suggestRetry: true,
    };
  }

  return {
    kind: 'unknown',
    code: parsed.code,
    title: 'Request Failed',
    description: parsed.plainSummary || 'An unexpected error interrupted this response.',
    rawDetails: raw,
    suggestRetry: true,
    suggestKeys: true,
  };
}
