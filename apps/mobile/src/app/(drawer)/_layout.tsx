import { isChineseAppLocale } from "@/lib/app-locale";
import { useTheme } from "@/hooks/use-theme";
import { Tabs, usePathname, useRouter } from "expo-router";
import { Bot, MessageSquare, Settings, Workflow } from "lucide-react-native";
import { View, useWindowDimensions } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { DesktopNavigationRail, type DesktopTab } from "@/components/chat/DesktopNavigationRail";
import { shouldShowDesktopNavigation } from "@/components/chat/workspace-layout";
import { useState } from "react";
import {
  DesktopNavigationProvider,
  type DesktopSessionPanel,
} from "@/components/chat/desktop-navigation-context";

const zh = isChineseAppLocale;

export default function MainTabsLayout() {
  const theme = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const isDesktop = shouldShowDesktopNavigation(width);
  const [panel, setPanel] = useState<DesktopSessionPanel>({ kind: "list" });

  const activeTab: DesktopTab = pathname.includes("bots")
    ? "bots"
    : pathname.includes("workflow")
      ? "workflow"
      : pathname.includes("settings")
        ? "settings-tab"
        : "index";

  const handleSelectTab = (tab: DesktopTab) => {
    if (tab === "index") {
      router.navigate("/(drawer)");
    } else {
      router.navigate(`/(drawer)/${tab}`);
    }
  };

  const tabsContent = (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.textSecondary,
        tabBarHideOnKeyboard: true,
        tabBarStyle: isDesktop
          ? { display: "none" }
          : {
              ...styles.tabBar,
              backgroundColor: theme.backgroundAlt,
              borderTopColor: theme.borderSubtle,
            },
        tabBarLabelStyle: styles.tabBarLabel,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: zh ? "会话" : "Sessions",
          tabBarIcon: ({ color, size }) => <MessageSquare color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="bots"
        options={{
          title: "BOT",
          tabBarIcon: ({ color, size }) => <Bot color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="workflow"
        options={{
          title: "Workflow",
          tabBarIcon: ({ color, size }) => <Workflow color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="settings-tab"
        options={{
          title: zh ? "设置" : "Settings",
          tabBarIcon: ({ color, size }) => <Settings color={color} size={size} />,
        }}
      />
    </Tabs>
  );

  return (
    <DesktopNavigationProvider
      value={{ enabled: isDesktop, activeTab, onSelectTab: handleSelectTab, panel, setPanel }}
    >
      <View style={styles.desktopContainer}>
        {isDesktop && activeTab !== "index" && activeTab !== "workflow" && activeTab !== "bots" ? (
          <DesktopNavigationRail activeTab={activeTab} onSelectTab={handleSelectTab} />
        ) : null}
        <View style={styles.desktopContent}>{tabsContent}</View>
      </View>
    </DesktopNavigationProvider>
  );
}

const styles = StyleSheet.create({
  desktopContainer: {
    flex: 1,
    flexDirection: "row",
  },
  desktopContent: {
    flex: 1,
  },
  tabBar: {
    paddingTop: 6,
  },
  tabBarLabel: {
    fontSize: 11,
    fontWeight: "600",
  },
});
