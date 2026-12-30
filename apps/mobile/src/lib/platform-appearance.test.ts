import { describe, expect, it, vi } from "vitest";
import { applyPlatformAppearance } from "./platform-appearance";

describe("platform appearance", () => {
  it("supports web appearance without a system theme setter", () => {
    expect(() => applyPlatformAppearance({}, "dark")).not.toThrow();
  });

  it("preserves native system, light and dark overrides", () => {
    const setColorScheme = vi.fn();
    const appearance = { setColorScheme };
    for (const mode of ["system", "light", "dark"] as const) {
      applyPlatformAppearance(appearance, mode);
    }
    expect(setColorScheme.mock.calls).toEqual([["unspecified"], ["light"], ["dark"]]);
  });
});
