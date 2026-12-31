import { isChineseAppLocale } from "@/lib/app-locale";
import type { Bot } from "codex-relay/api-schema";
import { useDesktopPaneRouter } from "@/components/chat/desktop-pane-router";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";

import { useDesktopDetailInsets } from "@/components/chat/desktop-detail-insets";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

import { botColorPalette } from "@/constants/appearance";

export const botPalette = botColorPalette;
const zh = isChineseAppLocale;
export const botText = (cn: string, en: string) => (zh ? cn : en);
export const botError = (error: unknown) =>
  error instanceof Error
    ? error.message
    : botText("操作失败，请重试", "Operation failed. Try again.");

export function BotAvatar({ bot, size = 48 }: { bot: Pick<Bot, "name" | "color">; size?: number }) {
  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size * 0.28,
          backgroundColor: `${bot.color}28`,
          borderColor: `${bot.color}40`,
        },
      ]}
    >
      <Text
        numberOfLines={1}
        style={[
          styles.avatarText,
          { color: bot.color, fontSize: size * 0.43, lineHeight: size * 0.6 },
        ]}
      >
        {Array.from(bot.name.trim())[0]?.toUpperCase() ?? "B"}
      </Text>
    </View>
  );
}

export function BotPage({
  children,
  title,
  action,
  backLabel,
  onBack,
  onTitlePress,
}: {
  children: ReactNode;
  title: string;
  action?: ReactNode;
  backLabel?: string;
  onBack?: () => void;
  onTitlePress?: () => void;
}) {
  const router = useDesktopPaneRouter();
  const theme = useTheme();
  const embedded = useDesktopDetailInsets();
  return (
    <SafeAreaView
      edges={embedded ? ["bottom"] : ["top", "bottom", "left", "right"]}
      style={[styles.page, { backgroundColor: theme.background }]}
    >
      <View style={[styles.header, { borderBottomColor: theme.backgroundSelected }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backLabel ?? botText("返回", "Back")}
          onPress={onBack ?? (() => router.back())}
          style={styles.back}
        >
          {backLabel ? (
            <Text style={[styles.backText, { color: theme.powerBlue }]}>{backLabel}</Text>
          ) : (
            <Icon name="back" size={24} tintColor={theme.powerBlue} />
          )}
        </Pressable>
        {onTitlePress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={title + " · " + botText("实例详情", "Instance details")}
            onPress={onTitlePress}
            style={{
              flex: 1,
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                textAlign: "center",
                fontFamily: Fonts.sansSemiBold,
                fontSize: 17,
                color: theme.text,
              }}
            >
              {title}
            </Text>
            <Icon name="chevronRight" size={16} tintColor={theme.textSecondary} />
          </Pressable>
        ) : (
          <Text numberOfLines={1} style={[styles.headerTitle, { color: theme.text }]}>
            {title}
          </Text>
        )}
        <View style={styles.action}>{action}</View>
      </View>
      {children}
    </SafeAreaView>
  );
}

export function BotPreviewTabs<Tab extends string>({
  tabs,
  selected,
  onSelect,
}: {
  tabs: { id: Tab; label: string }[];
  selected: Tab;
  onSelect: (tab: Tab) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.previewTabs, { borderColor: theme.backgroundSelected }]}>
      {tabs.map(({ id, label }) => (
        <Pressable
          key={id}
          accessibilityRole="tab"
          accessibilityState={{ selected: selected === id }}
          onPress={() => onSelect(id)}
          style={[
            styles.previewTab,
            selected === id && { backgroundColor: theme.backgroundSelected },
          ]}
        >
          <Text
            style={[
              styles.previewTabText,
              { color: selected === id ? theme.text : theme.textSecondary },
            ]}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function BotRow({
  title,
  subtitle,
  onPress,
  leading,
  trailing,
  compact = false,
  disabled = false,
  busy = false,
}: {
  title: string;
  subtitle?: string;
  onPress: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  compact?: boolean;
  disabled?: boolean;
  busy?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        compact && styles.compactRow,
        { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement },
      ]}
    >
      {leading}
      <View style={styles.rowCopy}>
        <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.text }]}>
          {title}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={compact ? 1 : 2}
            style={[styles.rowSubtitle, { color: theme.textSecondary }]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ?? <Icon name="chevronRight" size={17} tintColor={theme.textSecondary} />}
    </Pressable>
  );
}

export function BotPrimaryButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.primary, { backgroundColor: theme.powerBlue, opacity: disabled ? 0.45 : 1 }]}
    >
      <Text style={styles.primaryText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create((theme) => ({
  page: { flex: 1 },
  header: {
    height: 57,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 15,
  },
  back: { width: 72, height: 44, justifyContent: "center" },
  backText: { fontFamily: Fonts.sansMedium, fontSize: 15 },
  headerTitle: { flex: 1, textAlign: "center", fontFamily: Fonts.sansSemiBold, fontSize: 17 },
  action: { width: 72, alignItems: "flex-end" },
  previewTabs: {
    flexDirection: "row",
    gap: 4,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 4,
    borderWidth: 1,
    borderRadius: 12,
  },
  previewTab: { flex: 1, minHeight: 44, justifyContent: "center", borderRadius: 9, padding: 8 },
  previewTabText: { fontFamily: Fonts.sansSemiBold, fontSize: 13, textAlign: "center" },
  avatar: {
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    borderWidth: 1,
  },
  avatarText: { fontFamily: Fonts.sansBold, fontWeight: "700", textAlign: "center" },
  row: {
    minHeight: 74,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  compactRow: {
    minHeight: 60,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 10,
  },
  rowCopy: { flex: 1, minWidth: 0, gap: 4 },
  rowTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 16 },
  rowSubtitle: { fontFamily: Fonts.sans, fontSize: 12, lineHeight: 17 },
  primary: {
    minHeight: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  primaryText: { color: theme.onAccent, fontFamily: Fonts.sansSemiBold, fontSize: 15 },
}));
