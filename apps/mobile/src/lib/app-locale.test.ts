import { describe, expect, it } from "vitest";
import { resolvePreferredLocale } from "./app-locale-preference";

describe("application language preference", () => {
  it("prefers the actual iOS Chinese language over Hermes Intl English fallback", () => {
    expect(resolvePreferredLocale(["zh-Hans-US", "en-US"], "en_US", "en-US")).toBe("zh-Hans-US");
  });
  it("keeps an explicitly preferred English app language", () => {
    expect(resolvePreferredLocale(["en-US", "zh-Hans"], "zh_CN", "zh-CN")).toBe("en-US");
  });
  it("uses the Android native locale when no Apple language list exists", () => {
    expect(resolvePreferredLocale(undefined, "zh_CN", "en-US")).toBe("zh-CN");
  });
  it("uses the web language or Intl fallback when no native preference exists", () => {
    expect(resolvePreferredLocale(undefined, undefined, "en-GB")).toBe("en-GB");
    expect(resolvePreferredLocale(undefined, undefined, undefined)).toBe("zh-CN");
  });
});
