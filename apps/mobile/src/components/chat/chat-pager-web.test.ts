import { describe, expect, it } from "vitest";
import { clampPagerIndex, pagerIndexFromScrollOffset } from "./chat-pager-model";
describe("browser chat pager", () => {
  it("clamps imperative page selection to existing children", () => {
    expect(clampPagerIndex(1, 2)).toBe(1);
    expect(clampPagerIndex(3, 2)).toBe(1);
    expect(clampPagerIndex(-1, 2)).toBe(0);
    expect(clampPagerIndex(1, 0)).toBe(0);
  });
  it("derives the selected page from valid browser horizontal offsets", () => {
    expect(pagerIndexFromScrollOffset(0, 390, 2)).toBe(0);
    expect(pagerIndexFromScrollOffset(390, 390, 2)).toBe(1);
    expect(pagerIndexFromScrollOffset(205, 390, 2)).toBe(1);
    expect(pagerIndexFromScrollOffset(390, 0, 2)).toBe(0);
    expect(pagerIndexFromScrollOffset(9999, 390, 2)).toBe(1);
  });
});
