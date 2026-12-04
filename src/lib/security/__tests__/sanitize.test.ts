import { describe, expect, it } from 'vitest';
import { extractArtifactFromContent } from '@/lib/ai/artifacts';
import {
  buildSandboxedSrcDoc,
  renderSafeMarkdownHtml,
  sanitizeHtmlFragment,
  sanitizeHtmlWithDomPurify,
  sanitizeSvgWithDomPurify,
} from '../sanitize';

describe('Sanitizer & Artifact Extraction', () => {
  it('strips script tags and inline event handlers from HTML fragments', () => {
    const dirty =
      '<div onclick="alert(1)">Hello<script>steal()</script><a href="javascript:evil()">Link</a></div>';
    const clean = sanitizeHtmlFragment(dirty);

    expect(clean).not.toContain('<script>');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('Hello');
  });

  it('escapes raw HTML inside Markdown rendering', () => {
    const md = '# Title\n\n<script>alert("xss")</script>\n\n**Bold** text';
    const html = renderSafeMarkdownHtml(md);

    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<strong>Bold</strong>');
  });

  it('wraps HTML fragments in CSP-hardened sandboxed srcDoc', () => {
    const doc = buildSandboxedSrcDoc('<h1>Widget</h1>');
    expect(doc).toContain('Content-Security-Policy');
    expect(doc).toContain('<h1>Widget</h1>');
  });

  it('extracts code, html, and mermaid artifacts from assistant output', () => {
    const mermaidRes = extractArtifactFromContent(
      'Here is your flow:\n```mermaid\ngraph TD\n  A[Client] --> B[Router]\n```'
    );
    expect(mermaidRes?.artifactType).toBe('diagram');
    expect(mermaidRes?.language).toBe('mermaid');

    const htmlRes = extractArtifactFromContent(
      'Preview:\n```html\n<div class="card"><h2>Hello Looma</h2></div>\n```'
    );
    expect(htmlRes?.artifactType).toBe('html');

    const tsRes = extractArtifactFromContent(
      'Code:\n```ts\nexport const sum = (a: number, b: number) => a + b;\n```'
    );
    expect(tsRes?.artifactType).toBe('code');
    expect(tsRes?.language).toBe('ts');
  });

  it('sanitizes untrusted HTML and Mermaid SVG payloads via DOMPurify', () => {
    const cleanHtml = sanitizeHtmlWithDomPurify(
      '<p>Safe</p><img src="x" onerror="alert(1)"><svg onload="alert(2)"><script>evil()</script></svg>'
    );
    expect(cleanHtml).toContain('<p>Safe</p>');
    expect(cleanHtml).not.toContain('onerror');
    expect(cleanHtml).not.toContain('onload');
    expect(cleanHtml).not.toContain('<script');

    const cleanSvg = sanitizeSvgWithDomPurify(
      '<svg xmlns="http://www.w3.org/2000/svg"><g><rect width="10" height="10" onclick="alert(1)"/><script>alert(2)</script></g></svg>'
    );
    expect(cleanSvg).toContain('<svg');
    expect(cleanSvg).toContain('<rect');
    expect(cleanSvg).not.toContain('onclick');
    expect(cleanSvg).not.toContain('<script');
  });
});
