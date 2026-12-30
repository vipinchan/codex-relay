import { describe, expect, it } from "vitest";
import { HotUpdater } from "./hot-updater-adapter.web";

describe("browser OTA boundary", () => {
  it("reports a local development channel and never performs a native bundle update", async () => {
    expect(HotUpdater.getChannel()).toBe("browser-development");
    expect(await HotUpdater.checkForUpdate()).toBeNull();
    await expect(HotUpdater.reload()).rejects.toThrow("Browser");
  });
});
