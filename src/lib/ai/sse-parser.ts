/**
 * Incremental Server-Sent Events (SSE) parser that buffers partial lines across TCP chunks
 * and flushes any remaining frame when the stream completes.
 */
export interface SseEventParser<T> {
  push: (chunk: Uint8Array) => T[];
  flush: () => T[];
}

function parseFrameBlock<T>(frame: string): T[] {
  const trimmedFrame = frame.trim();
  if (!trimmedFrame) return [];

  const dataLines: string[] = [];
  for (const rawLine of trimmedFrame.split('\n')) {
    if (!rawLine || rawLine.startsWith(':')) continue;
    if (rawLine.startsWith('data:')) {
      const payload = rawLine.slice(5).trimStart();
      if (payload && payload !== '[DONE]') {
        dataLines.push(payload);
      }
    }
  }

  if (dataLines.length === 0) return [];

  const joined = dataLines.join('\n');
  try {
    return [JSON.parse(joined) as T];
  } catch {
    // Fallback if multiple JSON payloads arrived in consecutive data: lines inside one frame
    const events: T[] = [];
    for (const line of dataLines) {
      try {
        events.push(JSON.parse(line) as T);
      } catch {
        // Ignore malformed partial frame
      }
    }
    return events;
  }
}

export function createSseEventParser<T>(): SseEventParser<T> {
  const decoder = new TextDecoder();
  let buffer = '';

  return {
    push(chunk: Uint8Array): T[] {
      buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      const events: T[] = [];
      for (const frame of frames) {
        events.push(...parseFrameBlock<T>(frame));
      }
      return events;
    },
    flush(): T[] {
      buffer += decoder.decode().replace(/\r\n/g, '\n');
      const remaining = buffer.trim();
      buffer = '';
      if (!remaining) return [];
      const events: T[] = [];
      for (const frame of remaining.split('\n\n')) {
        events.push(...parseFrameBlock<T>(frame));
      }
      return events;
    },
  };
}
