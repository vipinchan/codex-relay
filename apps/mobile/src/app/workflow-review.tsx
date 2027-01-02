import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { BotPage, BotRow, botError, botText } from "@/components/bots/bot-ui";
import { workflowReviewInbox } from "@/components/workflow/workflow-review-inbox";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useTheme } from "@/hooks/use-theme";
import {
  getCodexRelayCacheIdentity,
  hasCodexRelaySession,
  listWorkflowRuns,
} from "@/lib/codex-relay-api";

export default function WorkflowReviewRoute() {
  const theme = useTheme();
  const { runId } = useLocalSearchParams<{ runId?: string }>();
  const paired = hasCodexRelaySession();
  const ops = useComputerOperations({ listWorkflowRuns });
  const query = useQuery({
    queryKey: ["workflow-runs", getCodexRelayCacheIdentity()],
    queryFn: ops.listWorkflowRuns,
    enabled: paired,
    refetchInterval: 3000,
  });
  const items = workflowReviewInbox(
    query.data ?? [],
    typeof runId === "string" ? runId : undefined,
  );
  return (
    <DesktopDetailFrame owner="workflow">
      <BotPage
        title={botText("待验收", "Pending reviews")}
        onBack={() => router.replace("/workflow")}
      >
        <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
          <Text style={{ color: theme.textSecondary }}>
            {botText(
              "仅显示当前有效的待人工验收成果；打开对应阶段核对后再审批。",
              "Only current candidates awaiting human review are shown. Open the stage to inspect before approving.",
            )}
          </Text>
          {!paired ? (
            <Text style={{ color: theme.textSecondary }}>
              {botText("请先连接电脑。", "Connect a computer first.")}
            </Text>
          ) : query.isLoading ? (
            <ActivityIndicator color={theme.accent} />
          ) : query.error ? (
            <BotRow
              title={botText("加载失败，点击重试", "Could not load. Tap to retry.")}
              subtitle={botError(query.error)}
              onPress={() => void query.refetch()}
            />
          ) : !items.length ? (
            <Text style={{ color: theme.textSecondary }}>
              {botText("暂无待验收成果", "No candidates awaiting review")}
            </Text>
          ) : (
            items.map((item) => (
              <View key={item.attemptId}>
                <BotRow
                  title={[item.runName, item.stageName, item.taskName].filter(Boolean).join(" · ")}
                  subtitle={botText(
                    `第 ${item.ordinal} 次提交 · ${item.artifactCount} 个文件`,
                    `Attempt ${item.ordinal} · ${item.artifactCount} files`,
                  )}
                  onPress={() =>
                    router.push({
                      pathname: "/workflow-run/[id]",
                      params: {
                        id: item.runId,
                        stageId: item.stageId,
                        ...(item.taskId ? { taskId: item.taskId } : {}),
                        attemptId: item.attemptId,
                        review: "1",
                      },
                    })
                  }
                />
              </View>
            ))
          )}
        </ScrollView>
      </BotPage>
    </DesktopDetailFrame>
  );
}
