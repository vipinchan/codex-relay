import { createContext, useContext, type ReactNode } from "react";
import type { DesktopTab } from "./DesktopNavigationRail";
import type { SessionListItem } from "./session-list-model";

export type DesktopSessionPanel =
  | { kind: "list" }
  | { kind: "new" }
  | { kind: "session"; item: SessionListItem };

type DesktopNavigation = {
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  toggleSidebar: () => void;
  beginSidebarResize: () => void;
  resizeSidebar: (translation: number) => void;
  enabled: boolean;
  activeTab: DesktopTab;
  onSelectTab: (tab: DesktopTab) => void;
  panel: DesktopSessionPanel;
  setPanel: (panel: DesktopSessionPanel) => void;
};

const context = createContext<DesktopNavigation | undefined>(undefined);
export function DesktopNavigationProvider({
  value,
  children,
}: {
  value: DesktopNavigation;
  children: ReactNode;
}) {
  return <context.Provider value={value}>{children}</context.Provider>;
}
export function useDesktopNavigation() {
  const value = useContext(context);
  return value?.enabled ? value : undefined;
}
