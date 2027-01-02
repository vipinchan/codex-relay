import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  activeTab: "index",
  collapsed: false,
  width: 264,
  toggle: vi.fn(),
  navigate: vi.fn(),
}));
vi.stubGlobal("React", React);
vi.mock("react-native", () => ({
  Platform: { OS: "ios", constants: {} },
  View: ({ children, style }: any) => (
    <div data-width={Array.isArray(style) ? style.find((x: any) => x?.width)?.width : style?.width}>
      {children}
    </div>
  ),
  Pressable: ({ children, accessibilityLabel }: any) => (
    <button aria-label={accessibilityLabel}>{children}</button>
  ),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 32, left: 0, right: 0, bottom: 0 }),
  SafeAreaView: ({ children, edges, style }: any) => (
    <main data-edges={edges.join(",")} data-extra-top={style[1].paddingTop}>
      {children}
    </main>
  ),
}));
vi.mock("react-native-unistyles", () => ({ StyleSheet: { create: () => ({}), hairlineWidth: 1 } }));
vi.mock("@/hooks/use-theme", () => ({ useTheme: () => ({}) }));
vi.mock("@/components/ui/text", () => ({ Text: ({ children }: any) => children }));
vi.mock("@/components/ui/icon", () => ({ Icon: () => null }));
vi.mock("@/lib/app-locale", () => ({ isChineseAppLocale: false }));
vi.mock("./desktop-navigation-context", () => ({
  useDesktopNavigation: () => ({
    activeTab: state.activeTab,
    sidebarCollapsed: state.collapsed,
    sidebarWidth: state.width,
    toggleSidebar: state.toggle,
    onSelectTab: state.navigate,
  }),
}));
vi.mock("./DesktopNavigationRail", () => ({
  DesktopNavigationRail: ({ activeTab, layout, embedded }: any) => (
    <nav data-active={activeTab} data-layout={layout} data-embedded={embedded} />
  ),
}));
import { DesktopWorkspaceShell } from "./DesktopWorkspaceShell";

it.each(["index", "bots", "workflow", "settings-tab"])(
  "uses the same window-safe chrome for %s",
  (activeTab) => {
    state.activeTab = activeTab;
    state.collapsed = false;
    state.width = 264;
    const html = renderToStaticMarkup(
      <DesktopWorkspaceShell sidebar={() => "Module menu"}>Main panel</DesktopWorkspaceShell>,
    );
    expect(html).toContain("Codex Relay");
    expect(html).toContain('data-edges="top,left,right"');
    expect(html).toContain('data-width="264"');
    expect(html).toContain('data-layout="footer"');
    expect(html).toContain(`data-active="${activeTab}"`);
    expect(html).toContain('data-embedded="true"');
  },
);
it("uses the shared compact rail when collapsed", () => {
  state.collapsed = true;
  const html = renderToStaticMarkup(
    <DesktopWorkspaceShell sidebar={(c) => (c ? "Compact menu" : "Full menu")}>
      Main
    </DesktopWorkspaceShell>,
  );
  expect(html).toContain('data-width="56"');
  expect(html).toContain('data-layout="rail"');
  expect(html).toContain("Compact menu");
  expect(html).not.toContain("Codex Relay");
});
