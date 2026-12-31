import { expect, it, vi } from "vitest";
vi.mock("react-native", () => ({ Platform: { OS: "ios", constants: {} } }));
import { desktopSidebarWidth, desktopShellTopPadding } from "./workspace-layout";

it("keeps all module sidebars at the same expanded or collapsed width", () => {
  expect(desktopSidebarWidth(false, 264)).toBe(264);
  expect(desktopSidebarWidth(false, 318)).toBe(318);
  expect(desktopSidebarWidth(true, 318)).toBe(56);
});

it("reserves the Mac titlebar only once, including a missing native inset", () => {
  expect(desktopShellTopPadding(0, true)).toBe(32);
  expect(desktopShellTopPadding(24, true)).toBe(8);
  expect(desktopShellTopPadding(44, true)).toBe(0);
  expect(desktopShellTopPadding(0, false)).toBe(0);
});
