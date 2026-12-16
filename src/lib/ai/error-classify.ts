export type ClassifiedErrorKind =
  | 'key_missing'
  | 'network'
  | 'auth_required'
  | 'auth_invalid'
  | 'quota_exceeded'
  | 'model_unavailable'
  | 'context_too_long'
  | 'content_filter'
  | 'rate_limit'
  | 'timeout'
  | 'upstream_5xx'
  | 'validation'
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

function extractRawInput(err: unknown): {
  raw: string;
  explicitCode?: string;
  status?: number;
} {
  if (err === null || err === undefined) {
    return { raw: '' };
  }
  if (typeof err === 'string') {
    return { raw: err.trim() };
  }
  if (err instanceof Error) {
    const anyErr = err as Error & {
      code?: unknown;
      status?: unknown;
      technicalDetails?: unknown;
    };
    const explicitCode =
      typeof anyErr.code === 'string' || typeof anyErr.code === 'number'
        ? String(anyErr.code)
        : err.name && err.name !== 'Error'
          ? err.name
          : undefined;
    const status = typeof anyErr.status === 'number' ? anyErr.status : undefined;
    const details =
      typeof anyErr.technicalDetails === 'string' && anyErr.technicalDetails.trim()
        ? anyErr.technicalDetails.trim()
        : err.message.trim();
    return {
      raw: details || err.message.trim() || err.name,
      explicitCode,
      status,
    };
  }
  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const explicitCode =
      typeof obj.code === 'string' || typeof obj.code === 'number'
        ? String(obj.code)
        : undefined;
    const status = typeof obj.status === 'number' ? obj.status : undefined;
    const rawCandidate =
      typeof obj.technicalDetails === 'string' && obj.technicalDetails.trim()
        ? obj.technicalDetails
        : typeof obj.message === 'string' && obj.message.trim()
          ? obj.message
          : typeof obj.error === 'string' && obj.error.trim()
            ? obj.error
            : '';
    if (rawCandidate) {
      return { raw: rawCandidate.trim(), explicitCode, status };
    }
    try {
      return { raw: JSON.stringify(obj), explicitCode, status };
    } catch {
      return { raw: '', explicitCode, status };
    }
  }
  return { raw: String(err).trim() };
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
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      ''
    )
    .replace(/\brequest[_-]?id\s*[:=]\s*\S+/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s(:—-]+$/, '')
    .trim();
  return firstLine.slice(0, 180);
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
      plainSummary: "We couldn't complete that request. Please try again.",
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
    /\bkey_missing\b|\bmissing_api_key\b|missingapikeyerror|missingklingkeyerror|no .*api key configured|missing[_ -]?api[_ -]?key|api key (needed|missing|required)/i.test(
      combined
    )
  ) {
    return {
      code: 'KEY_MISSING',
      plainSummary: 'Add your API key in Settings to use this model.',
      rawDetails: raw,
    };
  }

  if (
    /\b402\b|\b1102\b|\bquota_exceeded\b|account balance not enough|insufficient[_ ]balance|insufficient_quota|quota[_ ]exceeded|credit balance|billing|out of credits|exceeded your current quota/i.test(
      combined
    )
  ) {
    return {
      code: '402',
      plainSummary: 'Out of provider credits. Switch to another model or add credits.',
      rawDetails: raw,
    };
  }

  if (
    /\b429\b|\brate_limited\b|rate[_ -]?limit|too many requests|requests per min|resource[_ ]exhausted/i.test(
      combined
    )
  ) {
    return {
      code: '429',
      plainSummary: 'Too many requests right now. Please wait a moment and try again.',
      rawDetails: raw,
    };
  }

  if (
    raw.toLowerCase() === 'unauthorized' ||
    /\bauth_required\b|sign in required|sign in to looma|please sign in/i.test(combined)
  ) {
    return {
      code: 'AUTH_REQUIRED',
      plainSummary: 'Please sign in to your Looma account to continue.',
      rawDetails: raw,
    };
  }

  if (
    /\b(401|403)\b|\bkey_invalid\b|invalid[_ -]?api[_ -]?key|authentication failed|authentication_error|expired key|incorrect api key|permission[_ ]denied|invalid[_ -]?token|\bjwt\b/i.test(
      combined
    )
  ) {
    return {
      code: /\b403\b/.test(combined) ? '403' : '401',
      plainSummary: 'Your API key was rejected or expired. Double-check it in Settings.',
      rawDetails: raw,
    };
  }

  if (
    /\b404\b|\bnot_found\b|\b1203\b|discontinued|deprecated|model.*not found|not_found|does not exist|no longer available/i.test(
      combined
    )
  ) {
    return {
      code: '404',
      plainSummary: 'This model is no longer available. Please choose another model.',
      rawDetails: raw,
    };
  }

  if (
    /\bcontext_too_long\b|\b413\b|context[_ -]?length|context[_ -]?too[_ -]?long|maximum context|max_tokens|prompt is too long|token limit|payload too large/i.test(
      combined
    )
  ) {
    return {
      code: 'CONTEXT_TOO_LONG',
      plainSummary: 'This conversation is too long for the selected model.',
      rawDetails: raw,
    };
  }

  if (
    /\bcontent_filtered\b|content[_ -]?filter|safety|blocked by|policy violation|recitation|prohibited_content/i.test(
      combined
    )
  ) {
    return {
      code: 'CONTENT_FILTERED',
      plainSummary: "The provider's safety filter blocked this request.",
      rawDetails: raw,
    };
  }

  if (
    /\b504\b|timed out|pre-first-token|etimedout|aborterror|\brequest timeout\b|\btimeout\b/i.test(
      combined
    ) &&
    !/\b50[023]\b|bad gateway|upstream[_ ]5xx/i.test(combined)
  ) {
    return {
      code: 'TIMEOUT',
      plainSummary: "The AI service didn't reply in time. Try again or pick a faster model.",
      rawDetails: raw,
    };
  }

  if (
    /failed to fetch|load failed|networkerror|network error|econnreset|econnrefused|offline|connection lost|fetch failed/i.test(
      combined
    )
  ) {
    return {
      code: 'NETWORK',
      plainSummary: 'Check your internet connection and try again.',
      rawDetails: raw,
    };
  }

  if (
    /\b50[023]\b|\b5\d\d\b|upstream[_ ]5xx|service unavailable|bad gateway|internal server error|overloaded|high demand/i.test(
      combined
    )
  ) {
    const statusMatch = combined.match(/\b(500|502|503|504)\b/);
    return {
      code: statusMatch ? statusMatch[1] : '5xx',
      plainSummary: 'The AI service is having a brief outage. Please try again shortly.',
      rawDetails: raw,
    };
  }

  if (
    /\bvalidation\b|unsupported.*format|\bheic\b|file size|invalid.*file|bad request|invalid_request|invalid input/i.test(
      combined
    )
  ) {
    return {
      code: 'VALIDATION',
      plainSummary: 'Check your prompt or uploaded file format and try again.',
      rawDetails: raw,
    };
  }

  const cleanLine = stripJsonAndStackTraces(extractedMessage);
  const looksTechnical =
    /\b(400|401|402|403|404|413|429|500|502|503|504)\b|UPSTREAM_5XX|KEY_MISSING|RATE_LIMITED|NOT_FOUND|requestId|TypeError|SyntaxError|ReferenceError|ECONN|ETIMEDOUT|\bstack\b/i.test(
      cleanLine
    );
  return {
    code: extractedCode || 'ERROR',
    plainSummary:
      cleanLine && !looksTechnical
        ? cleanLine
        : "We couldn't complete that request. Please try again.",
    rawDetails: raw,
  };
}

/**
 * Build a clean, natural plain-English fallback notice for banners and cards.
 * Never includes `{`, `\n`, HTTP codes, `BYOK`, or stack traces.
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
    core = `${params.failedModelName} was busy (rate limited), so we automatically switched to ${params.resolvedModelName}.`;
  } else if (code === '401' || code === '403' || /AUTH|KEY/i.test(code)) {
    core = `We couldn't use your key for ${params.failedModelName}, so we automatically switched to ${params.resolvedModelName}.`;
  } else if (code === '402' || /QUOTA/i.test(code)) {
    core = `${params.failedModelName} ran out of credits (quota exhausted), so we automatically switched to ${params.resolvedModelName}.`;
  } else if (code === '404' || /NOT_FOUND|1203/i.test(code)) {
    core = `${params.failedModelName} is no longer available, so we automatically switched to ${params.resolvedModelName}.`;
  } else if (code === 'TIMEOUT' || /TIMEOUT/i.test(code)) {
    core = `${params.failedModelName} took too long to respond, so we automatically switched to ${params.resolvedModelName}.`;
  } else {
    core = `${params.failedModelName} was temporarily unavailable, so we automatically switched to ${params.resolvedModelName}.`;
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

/**
 * Single plain-English error formatter for all UI banners, toasts, cards, and API responses.
 * Always returns warm, human-readable English with zero raw JSON, HTTP status codes,
 * stack traces, or developer jargon in `title` and `description`.
 */
export function toUserFriendlyError(
  err: unknown,
  options?: {
    providerName?: string;
  }
): ClassifiedErrorInfo {
  const { raw, explicitCode, status } = extractRawInput(err);
  const combinedHint = [explicitCode, status ? String(status) : '', raw]
    .filter(Boolean)
    .join(' ');
  const parsed = parseRawErrorMessage(combinedHint);
  const lower = combinedHint.toLowerCase();
  const rawDetails = raw || undefined;

  if (parsed.code === 'KEY_MISSING') {
    return {
      kind: 'key_missing',
      code: 'KEY_MISSING',
      title: 'API key needed',
      description: options?.providerName
        ? `Add your ${options.providerName} API key in Settings to use this feature, or turn on Demo Preview Mode to try it right away.`
        : 'Add your API key in Settings to use this model, or turn on Demo Preview Mode to try it right away.',
      rawDetails,
      suggestKeys: true,
      suggestRetry: false,
    };
  }

  if (parsed.code === '402' || status === 402) {
    return {
      kind: 'quota_exceeded',
      code: 'QUOTA_EXCEEDED',
      title: 'Out of provider credits',
      description:
        'Your account with this AI provider has reached its spending or credit limit. Switch to another model or add credits.',
      rawDetails,
      suggestKeys: true,
      suggestSwitchModel: true,
      suggestRetry: false,
    };
  }

  if (parsed.code === '429' || status === 429) {
    const secMatch = raw.match(/(?:retry[- ]after|wait|in)\s*:?\s*(\d+)\s*s?/i);
    const retryAfterSeconds = secMatch
      ? Math.min(300, Math.max(5, Number(secMatch[1])))
      : 30;
    return {
      kind: 'rate_limit',
      code: 'RATE_LIMITED',
      title: 'Too many requests right now',
      description:
        "This model is busy or you've sent too many requests in a short time. Wait a few seconds and try again, or switch models.",
      rawDetails,
      retryAfterSeconds,
      suggestRetry: true,
      suggestSwitchModel: true,
    };
  }

  if (parsed.code === 'AUTH_REQUIRED') {
    return {
      kind: 'auth_required',
      code: 'AUTH_REQUIRED',
      title: 'Please sign in to continue',
      description:
        'Sign in to your Looma account to send messages, save chats, and use your keys.',
      rawDetails,
      suggestKeys: false,
      suggestRetry: false,
    };
  }

  if (parsed.code === '401' || parsed.code === '403' || status === 401 || status === 403) {
    return {
      kind: 'auth_invalid',
      code: 'KEY_INVALID',
      title: "Your API key isn't working",
      description: options?.providerName
        ? `Couldn't connect to ${options.providerName} — double-check your key in Settings and try again.`
        : 'The key for this provider was rejected or expired. Double-check it in Settings and test the connection.',
      rawDetails,
      suggestKeys: true,
      suggestRetry: false,
    };
  }

  if (parsed.code === '404' || status === 404) {
    return {
      kind: 'model_unavailable',
      code: 'NOT_FOUND',
      title: 'This model is no longer available',
      description:
        'The selected model has been retired by the provider. Please pick another model from the dropdown and try again.',
      rawDetails,
      suggestSwitchModel: true,
      suggestRetry: false,
    };
  }

  if (parsed.code === 'CONTEXT_TOO_LONG' || status === 413) {
    return {
      kind: 'context_too_long',
      code: 'CONTEXT_TOO_LONG',
      title: 'Conversation is too long for this model',
      description:
        'Try starting a new thread, trimming your message, or switching to a model with a larger memory window.',
      rawDetails,
      suggestSwitchModel: true,
      suggestRetry: false,
    };
  }

  if (parsed.code === 'CONTENT_FILTERED') {
    return {
      kind: 'content_filter',
      code: 'CONTENT_FILTERED',
      title: "Couldn't process this request",
      description:
        "The provider's safety filter blocked this prompt or reply. Try rephrasing your request or switching models.",
      rawDetails,
      suggestSwitchModel: true,
      suggestRetry: true,
    };
  }

  if (parsed.code === 'TIMEOUT' || status === 504) {
    return {
      kind: 'timeout',
      code: 'TIMEOUT',
      title: 'The response took too long',
      description:
        "The AI service didn't reply in time. Click Retry or try a faster model.",
      rawDetails,
      suggestRetry: true,
      suggestSwitchModel: true,
    };
  }

  if (parsed.code === 'NETWORK') {
    return {
      kind: 'network',
      code: 'NETWORK',
      title: 'You appear to be offline',
      description: 'Check your internet connection and try again.',
      rawDetails,
      suggestRetry: true,
    };
  }

  if (
    /^5\d\d$|^5xx$/i.test(parsed.code) ||
    (typeof status === 'number' && status >= 500)
  ) {
    return {
      kind: 'upstream_5xx',
      code: 'UPSTREAM_5XX',
      title: 'AI service is temporarily down',
      description:
        'The provider is having a brief outage on their end. Please try again in a moment or switch to another model.',
      rawDetails,
      suggestRetry: true,
      suggestSwitchModel: true,
    };
  }

  if (
    parsed.code === 'VALIDATION' ||
    status === 400 ||
    /\b400\b/.test(lower)
  ) {
    return {
      kind: 'validation',
      code: 'VALIDATION',
      title: "Something in your request isn't supported",
      description:
        'Check your prompt or uploaded file format (JPG, PNG, WEBP, PDF) and try again.',
      rawDetails,
      suggestRetry: true,
    };
  }

  return {
    kind: 'unknown',
    code: 'UNKNOWN',
    title: 'Something went wrong',
    description:
      "We couldn't complete that request. Please try again, or switch to another model if it keeps happening.",
    rawDetails,
    suggestRetry: true,
    suggestKeys: true,
  };
}

export function classifyStreamError(
  rawMessage?: string | null
): ClassifiedErrorInfo {
  return toUserFriendlyError(rawMessage ?? '');
}
