import { afterEach, describe, expect, it, vi } from "vitest";
import { dfetchStream, dfetchDownload } from "./relay-fetch-adapter.web";

afterEach(() => vi.unstubAllGlobals());

describe("browser relay transport", () => {
  it("streams split UTF-8 bytes without losing data", async () => {
    const bytes = new TextEncoder().encode("白鹭");
    const mock = vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(bytes.slice(0, 2));
              controller.enqueue(bytes.slice(2));
              controller.close();
            },
          }),
        ),
    );
    vi.stubGlobal("fetch", mock);
    const chunks: string[] = [];
    const result = await dfetchStream("http://127.0.0.1:18787/stream", undefined, (chunk) =>
      chunks.push(chunk),
    );
    expect(result.ok).toBe(true);
    expect(chunks.join("")).toBe("白鹭");
  });

  it("preserves failure response body for the encrypted error handler", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("denied", { status: 403 })),
    );
    const chunks: string[] = [];
    const result = await dfetchStream("http://127.0.0.1:18787/stream", undefined, (chunk) =>
      chunks.push(chunk),
    );
    expect(result.status).toBe(403);
    expect(await result.text()).toBe("denied");
    expect(chunks).toHaveLength(0);
  });

  it("does not claim to support native cache paths in the browser", async () => {
    await expect(dfetchDownload()).rejects.toThrow("native file");
  });
});
