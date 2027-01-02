import { useRef, useState, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";
import { usePathname, useRouter, useGlobalSearchParams } from "expo-router";
import type { DesktopTab } from "./DesktopNavigationRail";
import { DesktopNavigationProvider, type DesktopSessionPanel } from "./desktop-navigation-context";
import {
  shouldShowDesktopNavigation,
  clampSidebarWidth,
  DESKTOP_SIDEBAR_DEFAULT_WIDTH,
} from "./workspace-layout";

/** Keep the desktop navigation state alive when the root stack opens details. */
export function DesktopNavigationHost({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ fromGroup?: string; fromWorkflowRunId?: string }>();
  const { width } = useWindowDimensions();
  const enabled = shouldShowDesktopNavigation(width);
  const primary = useRef<DesktopTab>("bots");
  const activeTab: DesktopTab =
    pathname === "/" || pathname === "/chat"
      ? "index"
      : pathname === "/bots" || pathname.startsWith("/bot/")
        ? "bots"
        : pathname.startsWith("/workflow")
          ? "workflow"
          : pathname.startsWith("/settings")
            ? "settings-tab"
            : pathname.startsWith("/bot-chat/") || pathname.startsWith("/bot-preview/")
              ? params.fromGroup === "1" ||
                params.fromWorkflowRunId ||
                primary.current === "workflow"
                ? "workflow"
                : "bots"
              : primary.current;
  if (
    pathname === "/" ||
    pathname === "/bots" ||
    pathname.startsWith("/bot/") ||
    pathname.startsWith("/workflow") ||
    pathname.startsWith("/bot-chat/") ||
    pathname.startsWith("/bot-preview/") ||
    pathname.startsWith("/settings")
  )
    primary.current = activeTab;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(DESKTOP_SIDEBAR_DEFAULT_WIDTH);
  const clampedWidth = clampSidebarWidth(sidebarWidth, width);
  const resizeStart = useRef(clampedWidth);
  const [panel, setPanel] = useState<DesktopSessionPanel>({ kind: "list" });
  return (
    <DesktopNavigationProvider
      value={{
        enabled,
        activeTab,
        panel,
        setPanel,
        sidebarCollapsed,
        sidebarWidth: clampedWidth,
        onSelectTab: (tab) => router.navigate(tab === "index" ? "/(drawer)" : `/(drawer)/${tab}`),
        toggleSidebar: () => setSidebarCollapsed((v) => !v),
        beginSidebarResize: () => {
          resizeStart.current = clampedWidth;
        },
        resizeSidebar: (translation) =>
          setSidebarWidth(clampSidebarWidth(resizeStart.current + translation, width)),
      }}
    >
      {children}
    </DesktopNavigationProvider>
  );
}
