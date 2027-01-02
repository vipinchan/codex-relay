import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";
import { Text } from "@/components/ui/text";
import { Icon } from "@/components/ui/icon";
import { useTheme } from "@/hooks/use-theme";
import { isChineseAppLocale as zh } from "@/lib/app-locale";
import { DesktopNavigationRail } from "./DesktopNavigationRail";
import { useDesktopNavigation } from "./desktop-navigation-context";
import { desktopShellTopPadding, desktopSidebarWidth } from "./workspace-layout";

/** One native window-safe desktop frame for all four primary tabs. */
export function DesktopWorkspaceShell({
  sidebar,
  actions,
  resizeHandle,
  children,
}: {
  sidebar: (collapsed: boolean) => ReactNode;
  actions?: ReactNode;
  resizeHandle?: ReactNode;
  children: ReactNode;
}) {
  const desktop = useDesktopNavigation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  if (!desktop) return <>{children}</>;
  const collapsed = desktop.sidebarCollapsed;
  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={[styles.shell, { paddingTop: desktopShellTopPadding(insets.top) }]}
    >
      <View
        style={[styles.sidebar, { width: desktopSidebarWidth(collapsed, desktop.sidebarWidth) }]}
      >
        <View style={styles.header}>
          {!collapsed && (
            <Text numberOfLines={1} style={styles.brand}>
              Codex Relay
            </Text>
          )}
          {!collapsed && actions}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              collapsed
                ? zh
                  ? "展开侧栏"
                  : "Expand sidebar"
                : zh
                  ? "折叠侧栏"
                  : "Collapse sidebar"
            }
            onPress={desktop.toggleSidebar}
            style={styles.iconButton}
          >
            <Icon
              name={collapsed ? "sidebarShow" : "sidebarHide"}
              size={18}
              tintColor={theme.textSecondary}
            />
          </Pressable>
        </View>
        <View style={styles.body}>{sidebar(collapsed)}</View>
        <DesktopNavigationRail
          activeTab={desktop.activeTab}
          onSelectTab={desktop.onSelectTab}
          layout={collapsed ? "rail" : "footer"}
          embedded
        />
      </View>
      {!collapsed && resizeHandle ? (
        <View
          style={{
            position: "absolute",
            left: desktopSidebarWidth(false, desktop.sidebarWidth) - 5,
            top: 0,
            bottom: 0,
            zIndex: 10,
          }}
        >
          {resizeHandle}
        </View>
      ) : null}
      <View style={styles.main}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create((theme) => ({
  shell: { flex: 1, flexDirection: "row", backgroundColor: theme.background },
  sidebar: {
    backgroundColor: theme.backgroundAlt,
    borderRightColor: theme.borderSubtle,
    borderRightWidth: StyleSheet.hairlineWidth,
    minHeight: 0,
  },
  header: { flexDirection: "row", alignItems: "center", padding: 10, gap: 5 },
  brand: { fontWeight: "700", fontSize: 15, flex: 1, minWidth: 0 },
  iconButton: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, minHeight: 0, overflow: "hidden" },
  main: { flex: 1, minWidth: 0, minHeight: 0, backgroundColor: theme.background },
}));
