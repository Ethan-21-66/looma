import DOMPurify from 'dompurify';

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strips dangerous inline event handlers, script/object/embed tags, and javascript: URLs
 * before rendering untrusted Markdown/HTML snippets.
 */
export function sanitizeHtmlFragment(html: string): string {
  return html
    .replace(/<\s*(script|iframe|object|embed|form)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|link|meta)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}

function getDomPurifyInstance() {
  if (typeof window === 'undefined') return null;
  const candidate = DOMPurify as unknown as {
    sanitize?: (dirty: string, config?: Record<string, unknown>) => string;
    default?: {
      sanitize?: (dirty: string, config?: Record<string, unknown>) => string;
    };
  };
  if (typeof candidate?.sanitize === 'function') return candidate;
  if (typeof candidate?.default?.sanitize === 'function') return candidate.default;
  return null;
}

/**
 * Strictly sanitizes HTML (including KaTeX and Shiki output) using DOMPurify.
 */
export function sanitizeHtmlWithDomPurify(html: string): string {
  const preCleaned = sanitizeHtmlFragment(html);
  const purifier = getDomPurifyInstance();
  if (!purifier?.sanitize) {
    return preCleaned;
  }
  return purifier.sanitize(preCleaned, {
    USE_PROFILES: { html: true, svg: true, mathMl: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'meta', 'link'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
    ALLOW_UNKNOWN_PROTOCOLS: false,
  });
}

/**
 * Strictly sanitizes rendered Mermaid SVG markup using DOMPurify.
 */
export function sanitizeSvgWithDomPurify(svg: string): string {
  const preCleaned = sanitizeHtmlFragment(svg);
  const purifier = getDomPurifyInstance();
  if (!purifier?.sanitize) {
    return preCleaned;
  }
  return purifier.sanitize(preCleaned, {
    USE_PROFILES: { svg: true, svgFilters: true, html: true },
    ADD_TAGS: ['foreignobject', 'foreignObject'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
    ALLOW_UNKNOWN_PROTOCOLS: false,
  });
}

export interface SandboxedSrcDocOptions {
  theme?: 'light' | 'dark';
  inspectMode?: boolean;
}

/**
 * Wraps user/LLM HTML or React-like snippet into a locked-down iframe srcDoc
 * executed inside `sandbox="allow-scripts"` (no allow-same-origin, no top navigation).
 * Injects a safe postMessage bridge for Console forwarding & optional click-to-select.
 */
export function buildSandboxedSrcDoc(
  rawHtml: string,
  options: SandboxedSrcDocOptions = {}
): string {
  const isFullDoc = /<!doctype|<html/i.test(rawHtml);
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: https: blob:;" />`;
  const theme = options.theme ?? 'light';
  const inspectFlag = Boolean(options.inspectMode);

  const bridgeScript = `<script>
(function(){
  try {
    var post = function(payload){ window.parent.postMessage(Object.assign({ source: 'looma-canvas' }, payload), '*'); };
    ['log','warn','error'].forEach(function(lvl){
      var orig = console[lvl];
      console[lvl] = function(){
        try {
          var args = Array.prototype.slice.call(arguments).map(function(a){
            if (typeof a === 'string') return a;
            try { return JSON.stringify(a); } catch(_) { return String(a); }
          }).join(' ');
          post({ kind: 'console', level: lvl, message: args.slice(0, 600) });
        } catch (err) {
          post({ kind: 'console', level: 'warn', message: 'Canvas log serialization warning: ' + String(err && err.message || err || 'unknown') });
        }
        if (orig) return orig.apply(console, arguments);
      };
    });
    window.addEventListener('error', function(ev){
      post({ kind: 'console', level: 'error', message: (ev.message || 'Runtime error') + (ev.lineno ? ' (L' + ev.lineno + ')' : '') });
    });
    window.addEventListener('unhandledrejection', function(ev){
      post({ kind: 'console', level: 'error', message: 'Unhandled rejection: ' + String(ev.reason || '') });
    });
    if (${inspectFlag ? 'true' : 'false'}) {
      var prevEl = null;
      document.addEventListener('mouseover', function(ev){
        if (prevEl) prevEl.style.outline = '';
        if (ev.target && ev.target.style) {
          ev.target.style.outline = '2px dashed #c8702a';
          prevEl = ev.target;
        }
      }, true);
      document.addEventListener('click', function(ev){
        ev.preventDefault();
        ev.stopPropagation();
        var t = ev.target;
        if (!t) return;
        var snippet = (t.outerHTML || t.textContent || t.tagName || '').slice(0, 260);
        post({ kind: 'element-select', snippet: snippet });
      }, true);
    }
  } catch (bridgeErr) {
    window.parent.postMessage({ source: 'looma-canvas', kind: 'console', level: 'warn', message: 'Canvas bridge init fallback: ' + String(bridgeErr && bridgeErr.message || 'restricted') }, '*');
  }
})();
</script>`;

  const themeStyleOverride =
    theme === 'dark'
      ? '<style>html,body{color-scheme:dark;background:#0f172a!important;color:#f8fafc!important;}</style>'
      : '';

  if (isFullDoc) {
    let doc = rawHtml;
    if (/<head[^>]*>/i.test(doc)) {
      doc = doc.replace(/<head([^>]*)>/i, `<head$1>${cspMeta}${themeStyleOverride}`);
    } else {
      doc = `${cspMeta}${themeStyleOverride}\n${doc}`;
    }
    if (/<\/body>/i.test(doc)) {
      return doc.replace(/<\/body>/i, `${bridgeScript}</body>`);
    }
    return `${doc}\n${bridgeScript}`;
  }

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    ${cspMeta}
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        padding: 16px;
        font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
        color: ${theme === 'dark' ? '#f8fafc' : '#0f172a'};
        background: ${theme === 'dark' ? '#0f172a' : '#ffffff'};
        line-height: 1.5;
      }
    </style>
  </head>
  <body>
    ${rawHtml}
    ${bridgeScript}
  </body>
</html>`;
}

/**
 * Safe lightweight Markdown-to-HTML converter for Living Canvas preview.
 * Escapes raw HTML first so untrusted LLM output cannot inject scripts.
 */
export function renderSafeMarkdownHtml(markdown: string): string {
  const escaped = escapeHtml(markdown);
  const lines = escaped.split('\n');
  const out: string[] = [];
  let inCodeBlock = false;

  for (const line of lines) {
    if (line.startsWith('```')) {
      if (inCodeBlock) {
        out.push('</code></pre>');
        inCodeBlock = false;
      } else {
        out.push(
          '<pre class="rounded-lg border border-border bg-muted/60 p-3 font-mono text-xs overflow-x-auto my-2"><code>'
        );
        inCodeBlock = true;
      }
      continue;
    }

    if (inCodeBlock) {
      out.push(`${line}\n`);
      continue;
    }

    if (line.startsWith('### ')) {
      out.push(`<h3 class="mt-4 mb-1.5 text-sm font-semibold">${formatInline(line.slice(4))}</h3>`);
    } else if (line.startsWith('## ')) {
      out.push(`<h2 class="mt-4 mb-2 text-base font-semibold">${formatInline(line.slice(3))}</h2>`);
    } else if (line.startsWith('# ')) {
      out.push(`<h1 class="mt-2 mb-2 text-lg font-bold">${formatInline(line.slice(2))}</h1>`);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      out.push(`<li class="ml-4 list-disc text-sm leading-relaxed">${formatInline(line.slice(2))}</li>`);
    } else if (line.trim() === '') {
      out.push('<div class="h-2"></div>');
    } else {
      out.push(`<p class="text-sm leading-relaxed">${formatInline(line)}</p>`);
    }
  }

  if (inCodeBlock) {
    out.push('</code></pre>');
  }

  return out.join('');
}

function formatInline(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(
      /`([^`]+)`/g,
      '<code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">$1</code>'
    );
}
