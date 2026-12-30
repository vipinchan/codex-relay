import { Pressable } from "react-native";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/use-theme";

/** Matches the disclosure affordance of the conversation section headers. */
export function WorkflowSectionHeading({
  title,
  count,
  collapsed,
  onToggle,
  searchActive = false,
}: {
  title: string;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  searchActive?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${count}`}
      accessibilityState={{ expanded: !collapsed, disabled: searchActive }}
      disabled={searchActive}
      onPress={onToggle}
      style={({ pressed }) => ({
        minHeight: 36,
        flex: 1,
        minWidth: 0,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <Icon
        name={collapsed ? "chevronRight" : "expand"}
        size={15}
        tintColor={theme.textMuted}
        strokeWidth={2.2}
      />
      <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, fontWeight: "600" }}>
        {title}
      </Text>
      <Text style={{ fontSize: 14, fontWeight: "600", color: theme.textSecondary }}>
        {count}
      </Text>
    </Pressable>
  );
}
