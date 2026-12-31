import { isChineseAppLocale } from "@/lib/app-locale";
import React from "react";
import { View, Text } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Bot, MessageSquare, Settings, Workflow } from "lucide-react-native";
import { useTheme } from "@/hooks/use-theme";
import { HoverablePressable } from "@/components/ui/hoverable-pressable";
import { MAC_ICON_RAIL_WIDTH, titlebarInset } from "./workspace-layout";

export type DesktopTab = "index" | "bots" | "workflow" | "settings-tab";

const zh = isChineseAppLocale;

export function DesktopNavigationRail({
  activeTab,
  onSelectTab,
  layout = "rail",
  embedded = false,
}: {
  activeTab: DesktopTab;
  onSelectTab: (tab: DesktopTab) => void;
  layout?: "rail" | "footer";
  embedded?: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const items: { id: DesktopTab; label: string; icon: typeof MessageSquare }[] = [
    {
      id: "index",
      label: zh ? "会话" : "Sessions",
      icon: MessageSquare,
    },
    {
      id: "bots",
      label: "BOT",
      icon: Bot,
    },
    {
      id: "workflow",
      label: "Workflow",
      icon: Workflow,
    },
    {
      id: "settings-tab",
      label: zh ? "设置" : "Settings",
      icon: Settings,
    },
  ];

  return (
    <View
      style={
        layout === "footer"
          ? styles.footer
          : [styles.rail, { paddingTop: embedded ? 12 : titlebarInset(insets.top) + 12 }]
      }
    >
      <View style={layout === "footer" ? styles.footerItems : styles.itemsContainer}>
        {items.map((item) => {
          const isActive = activeTab === item.id;
          const IconComponent = item.icon;
          const color = isActive ? theme.accent : theme.textSecondary;

          return (
            <HoverablePressable
              key={item.id}
              accessibilityLabel={item.label}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              onPress={() => onSelectTab(item.id)}
              style={({ pressed, hovered }) => [
                styles.itemButton,
                layout === "footer" && styles.footerButton,
                isActive && { backgroundColor: theme.backgroundElement },
                hovered && !isActive && { backgroundColor: theme.tintSoft },
                pressed && { opacity: 0.75 },
              ]}
            >
              {isActive && layout === "rail" ? (
                <View style={[styles.activeIndicator, { backgroundColor: theme.accent }]} />
              ) : null}
              <IconComponent color={color} size={layout === "footer" ? 18 : 22} />
              {layout === "footer" ? (
                <Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: "600" }}>
                  {item.label}
                </Text>
              ) : null}
            </HoverablePressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  rail: {
    width: MAC_ICON_RAIL_WIDTH,
    backgroundColor: theme.backgroundAlt,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: theme.borderSubtle,
    alignItems: "center",
    paddingBottom: 16,
    zIndex: 10,
  },
  footer: {
    backgroundColor: theme.backgroundAlt,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.borderSubtle,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  footerItems: {
    flexDirection: "row",
    gap: 3,
    alignItems: "center",
    justifyContent: "space-around",
  },
  footerButton: { flex: 1, minWidth: 0, width: undefined, height: 48, gap: 3 },
  itemsContainer: {
    width: "100%",
    alignItems: "center",
    gap: 12,
  },
  itemButton: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  activeIndicator: {
    position: "absolute",
    left: -8,
    top: 8,
    bottom: 8,
    width: 3,
    borderRadius: 2,
  },
}));
