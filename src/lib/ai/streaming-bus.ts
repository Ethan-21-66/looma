type StreamListener = (content: string) => void;

const activeBuffers = new Map<string, string>();
const listenersByMessageId = new Map<string, Set<StreamListener>>();

/**
 * Mutable-ref streaming buffer for isolated ~30fps StreamingBubble rendering.
 * Keeps completed MessageCard siblings completely decoupled from token deltas.
 */
export function setStreamingBufferText(messageId: string, fullText: string): void {
  activeBuffers.set(messageId, fullText);
  const subs = listenersByMessageId.get(messageId);
  if (!subs) return;
  for (const listener of subs) {
    listener(fullText);
  }
}

export function appendStreamingBufferText(
  messageId: string,
  delta: string
): string {
  const next = (activeBuffers.get(messageId) ?? '') + delta;
  setStreamingBufferText(messageId, next);
  return next;
}

export function getStreamingBufferText(messageId: string): string | undefined {
  return activeBuffers.get(messageId);
}

export function clearStreamingBuffer(messageId: string): void {
  activeBuffers.delete(messageId);
}

export function subscribeStreamingBuffer(
  messageId: string,
  listener: StreamListener
): () => void {
  let subs = listenersByMessageId.get(messageId);
  if (!subs) {
    subs = new Set();
    listenersByMessageId.set(messageId, subs);
  }
  subs.add(listener);
  return () => {
    const set = listenersByMessageId.get(messageId);
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) {
      listenersByMessageId.delete(messageId);
    }
  };
}
