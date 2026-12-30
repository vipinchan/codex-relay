import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { Text } from "@/components/ui/text";
import { BotRow, botError, botText } from "./bot-ui";
import { useTheme } from "@/hooks/use-theme";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import {
  getCodexRelayCacheIdentity,
  listBotWorkflowTemplateReferences,
} from "@/lib/codex-relay-api";
export function BotWorkflowReferences({ botId }: { botId: string }) {
  const theme = useTheme(),
    server = getCodexRelayCacheIdentity();
  const ops = useComputerOperations({ listBotWorkflowTemplateReferences });
  const query = useQuery({
    queryKey: ["bot-workflow-references", server, botId],
    queryFn: () => ops.listBotWorkflowTemplateReferences(botId),
  });
  return (
    <View style={{ gap: 8 }}>
      {query.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
      {query.error ? (
        <Text onPress={() => void query.refetch()} style={{ color: theme.danger }}>
          {botError(query.error)} · {botText("重试", "Retry")}
        </Text>
      ) : null}
      {query.data?.map((t) => (
        <BotRow
          key={t.id}
          title={t.name}
          subtitle={[
            t.kind === "pipeline" ? "Pipeline" : "Group",
            t.archivedAt ? botText("归档", "Archived") : null,
            t.draftReference ? botText("当前配置引用", "Draft references role") : null,
            t.publishedVersions.length ? t.publishedVersions.map((v) => "v" + v).join(" · ") : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          onPress={() =>
            router.push(
              t.kind === "pipeline"
                ? { pathname: "/workflow-template/[id]", params: { id: t.id } }
                : { pathname: "/workflow-group/template", params: { id: t.id } },
            )
          }
        />
      ))}
      {query.data?.length === 0 ? (
        <Text style={{ color: theme.textSecondary }}>
          {botText("暂无关联模板", "No associated templates")}
        </Text>
      ) : null}
    </View>
  );
}
