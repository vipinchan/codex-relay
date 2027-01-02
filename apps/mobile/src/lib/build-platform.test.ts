import { afterEach, describe, expect, it, vi } from "vitest";

describe("fork OTA release policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function config(mac: string, enable?: string, url?: string) {
    vi.resetModules();
    vi.stubEnv("EXPO_PUBLIC_MAC_LOCAL_BUILD", mac);
    vi.stubEnv("EXPO_PUBLIC_CODEX_RELAY_ENABLE_OTA", enable);
    vi.stubEnv("EXPO_PUBLIC_HOT_UPDATER_BASE_URL", url);
    return import("./build-platform");
  }

  it("requires explicit opt-in and a configured endpoint", async () => {
    expect((await config("0", undefined, "https://example.invalid")).isRelayOtaEnabled).toBe(false);
    expect((await config("0", "1", undefined)).isRelayOtaEnabled).toBe(false);
    expect((await config("0", "1", "https://example.invalid")).isRelayOtaEnabled).toBe(true);
  });

  it("never enables OTA for a local Mac build", async () => {
    expect((await config("1", "1", "https://example.invalid")).isRelayOtaEnabled).toBe(false);
  });
});
