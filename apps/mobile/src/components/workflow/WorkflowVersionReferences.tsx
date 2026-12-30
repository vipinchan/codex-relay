import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { View, ActivityIndicator } from "react-native";
import { Text } from "@/components/ui/text";
import { BotRow, botError, botText } from "@/components/bots/bot-ui";
import { useTheme } from "@/hooks/use-theme";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { getCodexRelayCacheIdentity, listWorkflowVersionInstances } from "@/lib/codex-relay-api";
export function WorkflowVersionReferences({
  templateId,
  version,
}: {
  templateId: string;
  version: number;
}) {
  const server = getCodexRelayCacheIdentity(),
    theme = useTheme();
  const [open, setOpen] = useState(false);
  const ops = useComputerOperations({ listWorkflowVersionInstances });
  const q = useQuery({
    queryKey: ["workflow-version-instances", server, templateId, version],
    queryFn: () => ops.listWorkflowVersionInstances(templateId, version),
    enabled: open,
  });
  return (
    <View>
      <BotRow
        title={
          botText("查看此版本引用的实例", "View instances of this version") +
          (q.data ? " · " + q.data.total : "")
        }
        onPress={() => setOpen(!open)}
      />
      {open && q.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
      {open && q.error ? (
        <Text style={{ color: theme.danger }} onPress={() => void q.refetch()}>
          {botError(q.error)} · {botText("重试", "Retry")}
        </Text>
      ) : null}
      {open &&
        q.data?.instances.map((r) => (
          <BotRow
            key={r.id}
            title={r.name}
            subtitle={[
              q.data.kind === "group" ? "Group" : "Pipeline",
              r.archivedAt ? botText("归档", "Archived") : r.state,
            ]
              .filter(Boolean)
              .join(" · ")}
            onPress={() =>
              router.push(
                q.data.kind === "group"
                  ? { pathname: "/bot-chat/[conversationId]", params: { conversationId: r.id } }
                  : { pathname: "/workflow-run/[id]", params: { id: r.id } },
              )
            }
          />
        ))}
      {open && q.data?.total === 0 ? (
        <Text style={{ color: theme.textSecondary }}>
          {botText("该版本没有实例", "No instances for this version")}
        </Text>
      ) : null}
      {open && q.data && q.data.total > q.data.instances.length ? (
        <Text style={{ color: theme.textSecondary }}>
          {botText(
            "仅显示最近50个；其它请在实例列表查看",
            "Showing 50 most recent; see the instance list for others",
          )}
        </Text>
      ) : null}
    </View>
  );
}
