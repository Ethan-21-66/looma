import { describe, expect, it } from 'vitest';
import {
  classifyStreamError,
  formatFallbackRoutingReason,
  formatFriendlyFallbackMessage,
  parseRawErrorMessage,
} from '@/lib/ai/error-classify';
import { queryRequestsFullDocument } from '@/lib/ai/rag';
import {
  renderSafeCanvasMarkdownHtml,
  sanitizeStyleAttribute,
} from '@/lib/canvas/markdown-html';
import { middleTruncateFilename, truncateOnWordBoundary } from '@/lib/utils';

describe('Live Demo Audit Fixes (P0 / P1)', () => {
  it('unwraps double-encoded JSON upstream errors without exposing braces or newlines', () => {
    const doubleEncoded =
      'upstream 5xx error ({"error":{"message":"{\\n \\"error\\": {\\n \\"code\\": 503,\\n \\"message\\": \\"Service temporarily overloaded\\"\\n }\\n}"}})';
    const parsed = parseRawErrorMessage(doubleEncoded);
    expect(parsed.code).toBe('503');
    expect(parsed.plainSummary).not.toContain('{');
    expect(parsed.plainSummary).not.toContain('\n');

    const classified = classifyStreamError(doubleEncoded);
    expect(classified.kind).toBe('upstream_5xx');
    expect(classified.description).not.toContain('{');
    expect(classified.description).not.toContain('\n');

    const banner = formatFriendlyFallbackMessage({
      failedModelName: 'Gemini 4 Hydrogen',
      resolvedModelName: 'GPT-OSS 120B (Groq)',
      failureCode: classified.code,
      rawError: doubleEncoded,
      restarted: true,
    });
    expect(banner).toContain('Gemini 4 Hydrogen');
    expect(banner).toContain('GPT-OSS 120B (Groq)');
    expect(banner).not.toContain('{');
    expect(banner).not.toContain('\n');

    const reason = formatFallbackRoutingReason({
      failedModelName: 'Gemini 4 Hydrogen',
      failureCode: '5xx',
    });
    expect(reason).toBe('Fallback · Gemini 4 Hydrogen unavailable (5xx)');
  });

  it('truncates thread titles on whole word boundaries and middle-truncates long filenames', () => {
    const title = truncateOnWordBoundary(
      'make sure that pdf includes all things mention in formate document and formate it in APA 7',
      50
    );
    expect(title.endsWith('…')).toBe(true);
    expect(title).not.toContain('formate do');

    const chip = middleTruncateFilename(
      'Project_Report_APA_7_-_Spatio-Temporal_Analysis_of_Urban_Heat_Islands_in_Whitefield_and_Electronic_City_Bengaluru_Karnataka.pdf',
      34
    );
    expect(chip.length).toBeLessThanOrEqual(34);
    expect(chip.endsWith('.pdf')).toBe(true);
    expect(chip).toContain('…');
  });

  it('sanitizes Canvas Markdown HTML, strips comments, formats bold in <p>, and replaces broken local images', () => {
    const template = [
      '<!-- COVER PAGE (no page number) -->',
      '<p style="text-align:center; position:fixed; background:url(evil.png);">',
      '<img src="CHITKARA_LOGO.png" alt="Chitkara Logo" style="width:120px;"/>',
      '</p>',
      '<p style="text-align:left; font-size:12pt; font-family:\'Times New Roman\';">',
      'Student Name: **Saksham** <br/>',
      '</p>',
      '<div style="page-break-before:always;"></div>',
    ].join('\n');

    const html = renderSafeCanvasMarkdownHtml(template);
    expect(html).not.toContain('COVER PAGE');
    expect(html).not.toContain('<!--');
    expect(html).toContain('<strong>Saksham</strong>');
    expect(html).toContain('looma-img-placeholder');
    expect(html).toContain('Chitkara Logo');
    expect(html).toContain('looma-page-break');
    expect(html).not.toContain('position:fixed');
    expect(html).not.toContain('evil.png');

    const cleanedStyle = sanitizeStyleAttribute(
      'text-align: center; font-size: 14pt; position: absolute; text-indent: -0.5in; margin-left: 0.5in;',
      'p'
    );
    expect(cleanedStyle).toContain('text-align: center');
    expect(cleanedStyle).toContain('font-size: 14pt');
    expect(cleanedStyle).toContain('text-indent: -0.5in');
    expect(cleanedStyle).toContain('margin-left: 0.5in');
    expect(cleanedStyle).not.toContain('position');
  });

  it('detects full-document retrieval intent keywords', () => {
    expect(
      queryRequestsFullDocument(
        'make sure that pdf includes all things mention in formate document'
      )
    ).toBe(true);
    expect(queryRequestsFullDocument('summarize section 2')).toBe(false);
  });
});
