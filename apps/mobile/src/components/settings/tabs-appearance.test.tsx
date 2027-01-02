import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { appearanceDark, appearanceLight } from "@/constants/appearance";

const ui = vi.hoisted(() => ({
  dark: false,
  os: "ios",
  tabBarButton: undefined as undefined | ((props: any) => React.ReactElement),
  renderedPressable: undefined as any,
  tabBarStyle: {} as { backgroundColor?: string; borderTopColor?: string },
}));

vi.mock("@/hooks/use-theme", () => ({
  useTheme: () => (ui.dark ? appearanceDark : appearanceLight),
}));
vi.mock("@/components/chat/DesktopNavigationRail", () => ({
  DesktopNavigationRail: () => null,
}));
vi.mock("@/lib/app-locale", () => ({ appLocale: "en-US", isChineseAppLocale: false }));
vi.mock("react-native", () => ({
  View: ({ children }: { children: React.ReactNode }) => children,
  useWindowDimensions: () => ({ width: 375, height: 812 }),
  Pressable: (props: any) => {
    ui.renderedPressable = props;
    return props.children;
  },
  Platform: {
    get OS() {
      return ui.os;
    },
    select: (values: Record<string, unknown>) => values.ios ?? values.default,
  },
}));
vi.mock("lucide-react-native", () => ({
  Bot: () => null,
  MessageSquare: () => null,
  Settings: () => null,
}));
vi.mock("react-native-unistyles", async () => {
  const { appearanceLight } = await import("@/constants/appearance");
  return {
    StyleSheet: {
      create: (styles: unknown) =>
        typeof styles === "function" ? styles(appearanceLight) : styles,
    },
  };
});
vi.mock("expo-router", () => ({
  useRouter: () => ({ navigate: vi.fn<(to: string) => void>() }),
  usePathname: () => "/(drawer)",
  Tabs: Object.assign(
    ({
      screenOptions,
    }: {
      screenOptions: { tabBarStyle: typeof ui.tabBarStyle; tabBarButton?: typeof ui.tabBarButton };
    }) => {
      ui.tabBarStyle = screenOptions.tabBarStyle;
      ui.tabBarButton = screenOptions.tabBarButton;
      return null;
    },
    { Screen: () => null },
  ),
}));

import MainTabsLayout from "@/app/(drawer)/_layout";

describe("tab appearance", () => {
  it("uses the resolved palette immediately while Unistyles is still on the old theme", () => {
    ui.dark = false;
    renderToStaticMarkup(<MainTabsLayout />);
    expect(ui.tabBarStyle.backgroundColor).toBe(appearanceLight.backgroundAlt);

    ui.dark = true;
    renderToStaticMarkup(<MainTabsLayout />);
    expect(ui.tabBarStyle.backgroundColor).toBe(appearanceDark.backgroundAlt);
    expect(ui.tabBarStyle.borderTopColor).toBe(appearanceDark.borderSubtle);
  });
});

it("replaces only Android bottom-tab borderless ripple with bounded opacity feedback", () => {
  ui.os = "android";
  renderToStaticMarkup(<MainTabsLayout />);
  expect(ui.tabBarButton).toBeTypeOf("function");
  const onPress = vi.fn();
  const originalStyle = { flex: 1 };
  renderToStaticMarkup(
    ui.tabBarButton!({
      android_ripple: { borderless: true },
      style: originalStyle,
      onPress,
      "aria-selected": true,
      role: "tab",
      children: <span>BOT</span>,
    }),
  );
  expect(ui.renderedPressable.android_ripple).toBeUndefined();
  expect(ui.renderedPressable.onPress).toBe(onPress);
  expect(ui.renderedPressable["aria-selected"]).toBe(true);
  expect(ui.renderedPressable.role).toBe("tab");
  expect(ui.renderedPressable.style({ pressed: false })).toEqual([originalStyle, false]);
  expect(ui.renderedPressable.style({ pressed: true })[1]).toEqual({ opacity: 0.78 });
  ui.os = "ios";
  renderToStaticMarkup(<MainTabsLayout />);
  expect(ui.tabBarButton).toBeUndefined();
});
