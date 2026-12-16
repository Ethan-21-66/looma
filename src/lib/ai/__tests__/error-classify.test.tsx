import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorFallbackBanner } from '@/components/chat/ErrorFallbackBanner';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';
import {
  classifyStreamError,
  formatFriendlyFallbackMessage,
  toUserFriendlyError,
} from '@/lib/ai/error-classify';
import { normalizeProviderError } from '@/lib/api/errors';

const FORBIDDEN_TECHNICAL_PATTERN =
  /[{}]|requestId|\bBYOK\b|\bJWT\b|\bSSE\b|\b(401|402|403|404|429|500|502|503|504)\b|UPSTREAM_5XX|code:\s*\d+/i;

describe('Plain-English Error Formatter & UI Surfaces', () => {
  it('converts Kling 404 discontinued JSON, 429, 401, 502, and Failed to fetch into clean plain English with zero JSON or codes', () => {
    const cases: Array<{
      raw: unknown;
      expectedKind: string;
      expectedTitle: string;
    }> = [
      {
        raw: new Error(
          'Kling API error (404): {"code":1203,"message":"model kling-v1 is discontinued","request_id":"req_abc123"}'
        ),
        expectedKind: 'model_unavailable',
        expectedTitle: 'This model is no longer available',
      },
      {
        raw: 'Kling API error (429): {"code":1102,"message":"Account balance not enough","request_id":"6532fbe6-7743-4188-89fc-34bfb2238f70"}',
        expectedKind: 'quota_exceeded',
        expectedTitle: 'Out of provider credits',
      },
      {
        raw: '429 Too Many Requests: {"error":{"code":429,"message":"Rate limit exceeded"}}',
        expectedKind: 'rate_limit',
        expectedTitle: 'Too many requests right now',
      },
      {
        raw: '401 Unauthorized: Invalid API key provided (JWT rejected)',
        expectedKind: 'auth_invalid',
        expectedTitle: "Your API key isn't working",
      },
      {
        raw: '502 Bad Gateway: UPSTREAM_5XX {"error":"gateway timeout"}',
        expectedKind: 'upstream_5xx',
        expectedTitle: 'AI service is temporarily down',
      },
      {
        raw: new TypeError('Failed to fetch'),
        expectedKind: 'network',
        expectedTitle: 'You appear to be offline',
      },
      {
        raw: 'KEY_MISSING: No API key configured for Kling',
        expectedKind: 'key_missing',
        expectedTitle: 'API key needed',
      },
      {
        raw: 'AUTH_REQUIRED: Sign in to Looma',
        expectedKind: 'auth_required',
        expectedTitle: 'Please sign in to continue',
      },
      {
        raw: '402 insufficient_quota: credit balance depleted',
        expectedKind: 'quota_exceeded',
        expectedTitle: 'Out of provider credits',
      },
      {
        raw: 'CONTEXT_TOO_LONG: maximum context length exceeded',
        expectedKind: 'context_too_long',
        expectedTitle: 'Conversation is too long for this model',
      },
      {
        raw: 'CONTENT_FILTERED: Blocked by provider safety filter',
        expectedKind: 'content_filter',
        expectedTitle: "Couldn't process this request",
      },
      {
        raw: 'Request timed out after 30000ms (ETIMEDOUT)',
        expectedKind: 'timeout',
        expectedTitle: 'The response took too long',
      },
      {
        raw: 'VALIDATION: Unsupported file format .heic',
        expectedKind: 'validation',
        expectedTitle: "Something in your request isn't supported",
      },
      {
        raw: 'Weird mystery crash\n    at Object.run (/app/src/index.ts:42:10)',
        expectedKind: 'unknown',
        expectedTitle: 'Something went wrong',
      },
    ];

    for (const c of cases) {
      const formatted = toUserFriendlyError(c.raw);
      expect(formatted.kind).toBe(c.expectedKind);
      expect(formatted.title).toBe(c.expectedTitle);
      expect(formatted.title).not.toMatch(FORBIDDEN_TECHNICAL_PATTERN);
      expect(formatted.description).not.toMatch(FORBIDDEN_TECHNICAL_PATTERN);
      expect(formatted.description.length).toBeGreaterThan(15);
    }

    // classifyStreamError stays aligned with toUserFriendlyError
    expect(classifyStreamError('Failed to fetch').title).toBe(
      'You appear to be offline'
    );
  });

  it('normalizes provider errors in api/errors.ts to plain English and keeps raw scrubbed payload in technicalDetails only', () => {
    const rawKlingErr = new Error(
      'Kling API error (404): {"code":1203,"message":"model kling-v1 is discontinued","key":"sk-secretkey12345678901234567890"}'
    );
    const normalized = normalizeProviderError(rawKlingErr, {
      provider: 'kling',
      requestId: 'req-kling-404',
    });

    expect(normalized.code).toBe('NOT_FOUND');
    expect(normalized.status).toBe(404);
    expect(normalized.message).not.toMatch(FORBIDDEN_TECHNICAL_PATTERN);
    expect(normalized.message).not.toContain('sk-secretkey');
    expect(normalized.technicalDetails).toBeDefined();
    expect(normalized.technicalDetails).not.toContain('sk-secretkey');
  });

  it('hides requestId and technical details inside the collapsed Details accordion in ErrorFallbackBanner', () => {
    render(
      <ErrorFallbackBanner
        errorMessage='Kling API error (404): {"code":1203,"message":"model discontinued"}'
        requestId="req-hidden-uuid-999"
        fallbackInfo={{
          requestedModelId: 'gemini-4-hydrogen',
          resolvedModelId: 'openai/gpt-oss-120b',
          reason: '429 rate limited {"error":{"code":429}}',
          failureCode: '429',
        }}
      />
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('This model is no longer available');
    expect(alert.textContent).not.toContain('{');
    expect(alert.textContent).not.toContain('1203');
    expect(alert.textContent).not.toContain('req-hidden-uuid-999');

    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Gemini 4 Hydrogen');
    expect(status.textContent).toContain('GPT-OSS 120B');
    expect(status.textContent).not.toContain('{');
    expect(status.textContent).not.toContain('429');

    // Expanding Details reveals requestId and raw details for debugging
    const detailsButtons = screen.getAllByRole('button', { name: /details/i });
    fireEvent.click(detailsButtons[detailsButtons.length - 1]!);
    expect(screen.getByText(/req-hidden-uuid-999/)).toBeInTheDocument();
  });

  it('renders plain-English fallback copy in LocalErrorBoundary without showing raw JS errors until Details is expanded', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = () => {
      throw new TypeError("Cannot read properties of undefined (reading 'foo')");
    };

    render(
      <LocalErrorBoundary title="Canvas Preview">
        <Broken />
      </LocalErrorBoundary>
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      'This section ran into a snag — click Reload to try again.'
    );
    expect(alert.textContent).not.toContain('Cannot read properties');

    fireEvent.click(screen.getByRole('button', { name: /details/i }));
    expect(alert.textContent).toContain('Cannot read properties');
    consoleSpy.mockRestore();
  });

  it('formats natural plain-English fallback notices without BYOK or status codes', () => {
    const msg = formatFriendlyFallbackMessage({
      failedModelName: 'Gemini 4 Hydrogen',
      resolvedModelName: 'GPT-OSS 120B',
      failureCode: '401',
    });
    expect(msg).toContain('Gemini 4 Hydrogen');
    expect(msg).toContain('GPT-OSS 120B');
    expect(msg).not.toMatch(FORBIDDEN_TECHNICAL_PATTERN);
  });
});
