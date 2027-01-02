import type { Ref } from "react";
import { isChineseAppLocale } from "@/lib/app-locale";
import { useTheme } from "@/hooks/use-theme";
import { Tabs } from "expo-router";
import { Bot, MessageSquare, Settings, Workflow } from "lucide-react-native";
import { Platform, Pressable, View, useWindowDimensions } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { shouldShowDesktopNavigation } from "@/components/chat/workspace-layout";
const zh = isChineseAppLocale;

export default function MainTabsLayout() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isDesktop = shouldShowDesktopNavigation(width);

  const tabsContent = (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.textSecondary,
        tabBarHideOnKeyboard: true,
        // Expo Router defaults to borderless Android ripples that can spill
        // outside the small tab cell. Keep navigation and accessibility props
        // but use the same subtle press feedback for each of the four tabs.
        tabBarButton:
          Platform.OS === "android"
            ? ({
                android_ripple: _ripple,
                pressColor: _color,
                pressOpacity: _opacity,
                hoverEffect: _hover,
                href: _href,
                ref,
                style,
                ...props
              }) => (
                <Pressable
                  {...props}
                  ref={ref as Ref<View>}
                  style={({ pressed }) => [style, pressed && styles.tabPressed]}
                />
              )
            : undefined,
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
    <View style={styles.desktopContainer}>
      <View style={styles.desktopContent}>{tabsContent}</View>
    </View>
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
  tabPressed: { opacity: 0.78 },
  tabBarLabel: {
    fontSize: 11,
    fontWeight: "600",
  },
});
