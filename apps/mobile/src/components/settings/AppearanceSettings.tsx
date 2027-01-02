import { appText } from "@/lib/app-text";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { ThemedText } from "@/components/themed-text";
import { AppBottomSheet, SheetActionRow, SheetSelectedDot } from "@/components/ui/bottom-sheet";
import { Icon } from "@/components/ui/icon";
import { type ThemeMode, Fonts, Spacing } from "@/constants/theme";
import { useTheme, useThemeMode } from "@/hooks/use-theme";
import { hapticSelection } from "@/lib/haptics";
import { setThemeMode } from "@/lib/theme-preference";

const modes: { value: ThemeMode; label: string; description: string }[] = [
  {
    value: "system",
    label: appText("跟随系统", "System"),
    description: appText("跟随设备的外观设置", "Follow your device appearance"),
  },
  {
    value: "light",
    label: appText("浅色", "Light"),
    description: appText("始终使用浅色外观", "Always use light appearance"),
  },
  {
    value: "dark",
    label: appText("深色", "Dark"),
    description: appText("始终使用深色外观", "Always use dark appearance"),
  },
];

export function AppearanceSettings() {
  const theme = useTheme();
  const mode = useThemeMode();
  const [visible, setVisible] = useState(false);
  const currentLabel =
    modes.find((option) => option.value === mode)?.label ?? appText("跟随系统", "System");

  return (
    <View style={styles.section}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.sectionLabel}>
        {appText("外观", "Appearance")}
      </ThemedText>
      <Pressable
        accessibilityLabel={appText("更改主题", "Change theme")}
        accessibilityRole="button"
        accessibilityValue={{ text: currentLabel }}
        onPress={() => {
          hapticSelection();
          setVisible(true);
        }}
        style={[styles.row, { backgroundColor: theme.backgroundElement }]}
      >
        <ThemedText type="smallBold" style={styles.rowTitle}>
          {appText("主题", "Theme")}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {currentLabel}
        </ThemedText>
        <Icon name="chevronRight" size={16} tintColor={theme.textSecondary} />
      </Pressable>
      <AppBottomSheet
        title={appText("主题", "Theme")}
        visible={visible}
        onClose={() => setVisible(false)}
      >
        {modes.map((option) => (
          <SheetActionRow
            key={option.value}
            accessibilityLabel={appText(`${option.label}主题`, `${option.label} theme`)}
            icon="settings"
            onPress={() => {
              setThemeMode(option.value);
              setVisible(false);
            }}
            selected={option.value === mode}
            subtitle={option.description}
            title={option.label}
            trailing={<SheetSelectedDot selected={option.value === mode} />}
          />
        ))}
      </AppBottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two },
  sectionLabel: {
    fontFamily: Fonts.sansMedium,
    fontSize: 11,
    lineHeight: 16,
    opacity: 0.68,
  },
  row: {
    alignItems: "center",
    borderRadius: 8,
    flexDirection: "row",
    gap: Spacing.two,
    minHeight: 56,
    paddingHorizontal: 16,
  },
  rowTitle: { flex: 1 },
});
