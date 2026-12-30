import { View } from "react-native";
import { HoverablePressable } from "@/components/ui/hoverable-pressable";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/use-theme";
import { StyleSheet } from "react-native-unistyles";

type Column = { title: string; weight: number };
type Row = {
  id: string;
  cells: string[];
  onOpen: () => void;
  statusColumn?: number;
  statusTone?: "success" | "attention" | "danger" | "neutral";
  progress?: { done: number; total: number };
};
export function DesktopWorkflowTable({ columns, rows }: { columns: Column[]; rows: Row[] }) {
  const theme = useTheme();
  return (
    <View style={[styles.table, { borderColor: theme.borderSubtle }]}>
      <View
        style={[
          styles.row,
          styles.heading,
          { backgroundColor: theme.backgroundAlt, borderBottomColor: theme.borderSubtle },
        ]}
      >
        {columns.map((c, i) => (
          <Text
            key={i}
            style={{ flex: c.weight, color: theme.textSecondary, fontSize: 12, fontWeight: "600" }}
          >
            {c.title}
          </Text>
        ))}
      </View>
      {rows.map((row) => (
        <HoverablePressable
          key={row.id}
          accessibilityRole="button"
          accessibilityLabel={row.cells.filter(Boolean).join(" · ")}
          onPress={row.onOpen}
          style={({ pressed, hovered }) => [
            styles.row,
            {
              borderBottomColor: theme.borderSubtle,
              backgroundColor: pressed || hovered ? theme.backgroundSelected : theme.background,
            },
          ]}
        >
          {columns.map((c, i) => (
            <View key={i} style={{ flex: c.weight, minWidth: 0, gap: 4 }}>
              {i === row.statusColumn ? (
                <Text
                  numberOfLines={1}
                  style={{
                    alignSelf: "flex-start",
                    paddingHorizontal: 7,
                    paddingVertical: 4,
                    borderRadius: 5,
                    fontWeight: "600",
                    fontSize: 12,
                    color:
                      row.statusTone === "success"
                        ? theme.success
                        : row.statusTone === "danger"
                          ? theme.danger
                          : row.statusTone === "attention"
                            ? theme.accent
                            : theme.textSecondary,
                    backgroundColor:
                      row.statusTone === "success"
                        ? theme.successSoft
                        : row.statusTone === "danger"
                          ? theme.dangerSoft
                          : row.statusTone === "attention"
                            ? theme.accentSoft
                            : theme.backgroundElement,
                  }}
                >
                  {row.cells[i]}
                </Text>
              ) : (
                <Text
                  numberOfLines={2}
                  style={{
                    fontWeight: i === 0 ? "600" : "400",
                    color: i === 0 ? theme.text : theme.textSecondary,
                    fontSize: 13,
                  }}
                >
                  {row.cells[i]}
                </Text>
              )}
              {row.progress && i === columns.length - 1 && (
                <View
                  style={{
                    height: 5,
                    borderRadius: 3,
                    backgroundColor: theme.backgroundElement,
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={{
                      height: 5,
                      width: `${Math.round((100 * row.progress.done) / Math.max(1, row.progress.total))}%`,
                      backgroundColor: theme.success,
                      borderRadius: 3,
                    }}
                  />
                </View>
              )}
            </View>
          ))}
        </HoverablePressable>
      ))}
    </View>
  );
}
const styles = StyleSheet.create({
  table: { borderWidth: 1, borderRadius: 10, overflow: "hidden" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 58,
  },
  heading: { minHeight: 38, paddingVertical: 10 },
});
