import { afterEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  os: "ios",
  settings: {} as Record<string, unknown>,
  legacySettings: {} as Record<string, unknown>,
  localeIdentifier: undefined as string | undefined,
}));

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return native.os;
    },
  },
  Settings: { get: (key: string) => native.settings[key] },
  NativeModules: {
    SettingsManager: {
      get settings() {
        return native.legacySettings;
      },
    },
  },
  I18nManager: { getConstants: () => ({ localeIdentifier: native.localeIdentifier }) },
}));

afterEach(() => {
  vi.resetModules();
  native.os = "ios";
  native.settings = {};
  native.legacySettings = {};
  native.localeIdentifier = undefined;
});

describe("native app language bridge", () => {
  it("reads Chinese from the iOS preferred languages even when the locale is English", async () => {
    native.settings = { AppleLanguages: ["zh-Hans-US", "en-US"], AppleLocale: "en_US" };
    const locale = await import("./app-locale");
    expect(locale.appLocale).toBe("zh-Hans-US");
    expect(locale.isChineseAppLocale).toBe(true);
  });
  it("does not override an explicitly preferred English app language", async () => {
    native.settings = { AppleLanguages: ["en-US", "zh-Hans"], AppleLocale: "zh_CN" };
    expect((await import("./app-locale")).isChineseAppLocale).toBe(false);
  });
  it("reads the Android app locale identifier", async () => {
    native.os = "android";
    native.localeIdentifier = "zh_CN";
    const locale = await import("./app-locale");
    expect(locale.appLocale).toBe("zh-CN");
    expect(locale.isChineseAppLocale).toBe(true);
  });
});
