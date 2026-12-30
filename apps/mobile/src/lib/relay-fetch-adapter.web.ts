type BrowserRequestInit = RequestInit & { timeoutMs?: number };

// Use the browser's real network transport and CORS policy; no native bridge.
export function dfetch(input: RequestInfo | URL, init?: BrowserRequestInit) {
  return globalThis.fetch(input, init);
}
export const nitroFetch = dfetch;

export async function dfetchStream(
  input: RequestInfo | URL,
  init: BrowserRequestInit | undefined,
  onChunk: (chunk: string) => void,
): Promise<Response> {
  const controller = new AbortController();
  const upstream = init?.signal;
  const abort = () => controller.abort(upstream?.reason);
  if (upstream?.aborted) abort();
  else upstream?.addEventListener("abort", abort, { once: true });
  const timer =
    init?.timeoutMs === undefined
      ? undefined
      : setTimeout(() => controller.abort(new Error("Relay stream timed out")), init.timeoutMs);
  try {
    const response = await globalThis.fetch(input, { ...init, signal: controller.signal });
    if (!response.ok || !response.body) return response;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });
        if (text) onChunk(text);
      }
      const rest = decoder.decode();
      if (rest) onChunk(rest);
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    return new Response(null, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    upstream?.removeEventListener("abort", abort);
  }
}

// Native files do not exist on web. A dedicated browser download/cache path is
// required before accepting this feature; do not pretend a file was written.
export async function dfetchDownload(): Promise<never> {
  throw new Error("Browser cannot write a native file cache path");
}
