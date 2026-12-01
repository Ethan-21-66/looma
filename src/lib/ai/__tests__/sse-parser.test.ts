import { describe, expect, it } from 'vitest';
import { createSseEventParser } from '../sse-parser';

describe('createSseEventParser', () => {
  const encoder = new TextEncoder();

  it('buffers split TCP chunks cleanly without dropping JSON payloads', () => {
    const parser = createSseEventParser<{ type: string; text?: string }>();
    const full =
      'data: {"type":"meta"}\n\n' +
      'data: {"type":"delta","text":"Hello "}\n\n' +
      'data: {"type":"delta","text":"Looma!"}\n\n';

    // Split mid-JSON across multiple chunks
    const chunks = [
      encoder.encode(full.slice(0, 14)),
      encoder.encode(full.slice(14, 48)),
      encoder.encode(full.slice(48)),
    ];

    const collected = chunks.flatMap((c) => parser.push(c));
    collected.push(...parser.flush());

    expect(collected).toEqual([
      { type: 'meta' },
      { type: 'delta', text: 'Hello ' },
      { type: 'delta', text: 'Looma!' },
    ]);
  });

  it('flushes final trailing SSE frame even without terminating double newline', () => {
    const parser = createSseEventParser<{ type: string; modelId?: string }>();
    const partial = encoder.encode('data: {"type":"done","modelId":"gemini-3.8-flash"}');

    expect(parser.push(partial)).toEqual([]);
    expect(parser.flush()).toEqual([
      { type: 'done', modelId: 'gemini-3.8-flash' },
    ]);
  });

  it('normalizes CRLF and ignores SSE comment keepalives and [DONE]', () => {
    const parser = createSseEventParser<{ type: string }>();
    const raw = encoder.encode(
      ': keepalive\r\n\r\ndata: {"type":"delta"}\r\n\r\ndata: [DONE]\r\n\r\n'
    );

    expect(parser.push(raw)).toEqual([{ type: 'delta' }]);
    expect(parser.flush()).toEqual([]);
  });
});
