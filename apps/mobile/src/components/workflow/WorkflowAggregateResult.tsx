import { useState } from "react";
import { View } from "react-native";
import { Text } from "@/components/ui/text";
import { BotRow, botText } from "@/components/bots/bot-ui";
import { useTheme } from "@/hooks/use-theme";
import { parseWorkflowAggregateResult } from "./workflow-aggregate-result";

export function WorkflowAggregateResult({
  text,
  digest,
}: {
  text: string;
  digest?: string | null;
}) {
  const theme = useTheme();
  const [raw, setRaw] = useState(false);
  const tasks = parseWorkflowAggregateResult(text);
  if (!tasks) return <Text selectable>{text}</Text>;
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontWeight: "600" }}>
        {botText("汇总成果", "Aggregate result")} · {tasks.length}{" "}
        {botText("项已验收任务", "accepted tasks")}
      </Text>
      {tasks.map((task) => (
        <View
          key={task.key}
          style={{ padding: 10, gap: 5, backgroundColor: theme.backgroundElement, borderRadius: 8 }}
        >
          <Text style={{ fontWeight: "600" }}>{task.key}</Text>
          {task.result ? <Text selectable>{task.result}</Text> : null}
          {task.artifacts.map((a) => (
            <Text key={a.path} style={{ color: theme.textSecondary }}>
              {a.path} · {a.size} B
            </Text>
          ))}
        </View>
      ))}
      {digest ? (
        <Text selectable style={{ color: theme.textSecondary }}>
          SHA256 {digest}
        </Text>
      ) : null}
      <BotRow
        title={
          raw
            ? botText("收起原始汇总", "Hide original manifest")
            : botText("查看原始汇总", "View original manifest")
        }
        onPress={() => setRaw(!raw)}
      />
      {raw ? <Text selectable>{text}</Text> : null}
    </View>
  );
}
