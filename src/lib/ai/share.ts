import { escapeHtml } from '@/lib/security/sanitize';
import type { UnifiedMessage } from '@/types/ai';

export interface SharedThreadMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  modelId: string | null;
  createdAt: string;
}

export interface SharedThreadPayload {
  version: 1;
  title: string;
  sharedAt: string;
  messages: SharedThreadMessage[];
}

function toBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Utf8(b64url: string): string {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const mod = padded.length % 4;
  const full = mod === 0 ? padded : padded + '='.repeat(4 - mod);
  const binary = atob(full);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeThreadSharePayload(params: {
  title: string;
  messages: UnifiedMessage[];
}): string {
  const payload: SharedThreadPayload = {
    version: 1,
    title: params.title,
    sharedAt: new Date().toISOString(),
    messages: params.messages.slice(-40).map((m) => ({
      role: m.role,
      content: m.content.slice(0, 6000),
      modelId: m.modelId,
      createdAt: m.createdAt,
    })),
  };
  return toBase64Utf8(JSON.stringify(payload));
}

export function decodeThreadSharePayload(
  encoded: string
): SharedThreadPayload | null {
  try {
    const raw = fromBase64Utf8(encoded.trim());
    const parsed = JSON.parse(raw) as Partial<SharedThreadPayload>;
    if (
      parsed.version !== 1 ||
      typeof parsed.title !== 'string' ||
      !Array.isArray(parsed.messages)
    ) {
      return null;
    }
    return {
      version: 1,
      title: parsed.title,
      sharedAt:
        typeof parsed.sharedAt === 'string'
          ? parsed.sharedAt
          : new Date().toISOString(),
      messages: parsed.messages.map((m) => ({
        role: m.role === 'assistant' || m.role === 'system' ? m.role : 'user',
        content: typeof m.content === 'string' ? m.content : '',
        modelId: typeof m.modelId === 'string' ? m.modelId : null,
        createdAt: typeof m.createdAt === 'string' ? m.createdAt : '',
      })),
    };
  } catch {
    return null;
  }
}

export function buildThreadMarkdownExport(params: {
  title: string;
  messages: UnifiedMessage[];
}): string {
  const lines = [
    `# ${params.title}`,
    `_Exported from Looma Studio on ${new Date().toISOString()}_`,
    '',
  ];
  for (const msg of params.messages) {
    const speaker =
      msg.role === 'user'
        ? 'You'
        : msg.modelId
          ? `Assistant (${msg.modelId})`
          : 'Assistant';
    lines.push(`## ${speaker}`, '', msg.content, '');
  }
  return lines.join('\n');
}

export function triggerThreadJsonExport(params: {
  title: string;
  threadId: string;
  messages: UnifiedMessage[];
}): void {
  const slug =
    params.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'thread';
  const payload = JSON.stringify(
    {
      id: params.threadId,
      title: params.title,
      exportedAt: new Date().toISOString(),
      messages: params.messages,
    },
    null,
    2
  );
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slug}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export function triggerThreadMarkdownExport(params: {
  title: string;
  messages: UnifiedMessage[];
}): void {
  const slug =
    params.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'thread';
  const md = buildThreadMarkdownExport(params);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slug}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

export function triggerThreadPdfPrint(params: {
  title: string;
  messages: UnifiedMessage[];
}): boolean {
  if (typeof window === 'undefined') return false;
  const win = window.open('', '_blank', 'width=900,height=720');
  if (!win) return false;
  const sections = params.messages
    .map((m) => {
      const label =
        m.role === 'user'
          ? 'You'
          : m.modelId
            ? `Assistant (${escapeHtml(m.modelId)})`
            : 'Assistant';
      return `<section style="margin-bottom:18px;padding:14px;border:1px solid #e5e7eb;border-radius:10px;">
        <div style="font-size:12px;font-weight:700;margin-bottom:6px;color:#4b5563;">${label}</div>
        <div style="white-space:pre-wrap;font-size:14px;line-height:1.55;color:#111827;">${escapeHtml(m.content)}</div>
      </section>`;
    })
    .join('');
  win.document.write(
    `<!DOCTYPE html><html><head><title>${escapeHtml(params.title)}</title></head><body style="font-family:system-ui,sans-serif;padding:28px;max-width:820px;margin:0 auto;">
      <h1 style="margin:0 0 18px;font-size:20px;">${escapeHtml(params.title)}</h1>
      ${sections}
    </body></html>`
  );
  win.document.close();
  win.focus();
  win.print();
  return true;
}
