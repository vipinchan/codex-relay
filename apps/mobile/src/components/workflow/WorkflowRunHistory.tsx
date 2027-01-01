import { filterWorkflowHistory } from "./workflow-run-layout";
import { BotRow, botError, botText } from "@/components/bots/bot-ui";
import { useDesktopPaneRouter } from "@/components/chat/desktop-pane-router";
import { Text } from "@/components/ui/text";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useTheme } from "@/hooks/use-theme";
import {
  getCodexRelayCacheIdentity,
  listWorkflowAttempts,
  listWorkflowRunEvents,
} from "@/lib/codex-relay-api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { formatWorkflowEvent } from "./workflow-presentation";
import { WorkflowAttemptHistory } from "./WorkflowAttemptHistory";
import { ArtifactPreview } from "./WorkflowRunArtifacts";
import { WorkflowDisclosure } from "./WorkflowRunPrimitives";

export function RunEventHistory({
  id,
  revision,
  stageNames,
  initiallyOpen = false,
}: {
  id: string;
  revision: number;
  stageNames: Record<string, string>;
  initiallyOpen?: boolean;
}) {
  const server = getCodexRelayCacheIdentity(),
    theme = useTheme();
  const ops = useComputerOperations({ listWorkflowRunEvents });
  const [open, setOpen] = useState(initiallyOpen),
    [before, setBefore] = useState<number | undefined>();
  const [expanded, setExpanded] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ["workflow-run-events", server, id, revision, before],
    queryFn: () => ops.listWorkflowRunEvents(id, before),
    enabled: open,
    refetchInterval: open && !before ? 3000 : false,
  });
  const zh = botText("zh", "en") === "zh";
  return (
    <View style={{ gap: 8 }}>
      <WorkflowDisclosure
        title={botText("运行与审批历史", "Run and approval history")}
        subtitle={botText(
          "按时间查看执行、审批与状态变化",
          "Execution, approvals and status changes",
        )}
        open={open}
        onPress={() => {
          setOpen(!open);
          setBefore(undefined);
          setExpanded(null);
        }}
      />
      {open && q.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
      {open && q.error ? (
        <Pressable onPress={() => void q.refetch()}>
          <Text style={{ color: theme.danger }}>
            {botError(q.error)} · {botText("重试", "Retry")}
          </Text>
        </Pressable>
      ) : null}
      {open && q.data?.events.length === 0 ? (
        <Text style={{ padding: 10, color: theme.textSecondary }}>
          {botText("暂无运行记录", "No activity yet")}
        </Text>
      ) : null}
      {open &&
        q.data?.events.map((e, i) => {
          const item = formatWorkflowEvent(e, stageNames, zh);
          const color =
            item.tone === "success"
              ? theme.success
              : item.tone === "danger"
                ? theme.danger
                : item.tone === "active"
                  ? theme.accent
                  : theme.textSecondary;
          return (
            <View key={e.id} style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ width: 18, alignItems: "center" }}>
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    marginTop: 6,
                    backgroundColor: color,
                  }}
                />
                {i < (q.data?.events.length ?? 0) - 1 ? (
                  <View
                    style={{ width: 1, flex: 1, backgroundColor: theme.borderSubtle, marginTop: 3 }}
                  />
                ) : null}
              </View>
              <View style={{ flex: 1, minWidth: 0, paddingBottom: 14, gap: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                  <Text style={{ fontWeight: "600", fontSize: 14, flex: 1 }}>{item.title}</Text>
                  <Text style={{ fontSize: 11, color: theme.textSecondary, paddingTop: 2 }}>
                    {item.time}
                  </Text>
                </View>
                {item.stage ? (
                  <Text style={{ fontSize: 12, color: theme.textSecondary }}>{item.stage}</Text>
                ) : null}
                {item.reason ? <Text style={{ fontSize: 13 }}>{item.reason}</Text> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: expanded === e.id }}
                  onPress={() => setExpanded(expanded === e.id ? null : e.id)}
                >
                  <Text style={{ fontSize: 11, color: theme.textSecondary }}>
                    {expanded === e.id
                      ? botText("收起技术详情", "Hide details")
                      : botText("技术详情 ›", "Technical details ›")}
                  </Text>
                </Pressable>
                {expanded === e.id ? (
                  <View
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      backgroundColor: theme.backgroundElement,
                      gap: 4,
                    }}
                  >
                    <Text selectable style={{ fontSize: 11, color: theme.textSecondary }}>
                      {e.createdAt} · {botText("修订", "Revision")} {e.revision} · {e.type}
                    </Text>
                    {e.fromState || e.toState ? (
                      <Text selectable style={{ fontSize: 11, color: theme.textSecondary }}>
                        {e.fromState ?? "—"} → {e.toState ?? "—"}
                      </Text>
                    ) : null}
                    {e.detail ? (
                      <Text selectable style={{ fontSize: 11, color: theme.textSecondary }}>
                        {JSON.stringify(e.detail, null, 2)}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}
      {open && q.data?.nextBefore ? (
        <BotRow
          compact
          title={botText("更早记录", "Older events")}
          onPress={() => {
            setBefore(q.data!.nextBefore!);
            setExpanded(null);
          }}
        />
      ) : null}
      {open && before ? (
        <BotRow
          compact
          title={botText("最新记录", "Latest events")}
          onPress={() => {
            setBefore(undefined);
            setExpanded(null);
          }}
        />
      ) : null}
    </View>
  );
}

export function StageHistory({
  runId,
  stageId,
  revision,
  focusedAttemptId,
  currentAttemptId,
  currentAttemptIds,
  attemptIds,
  taskKey,
}: {
  runId: string;
  stageId: string;
  revision: number;
  focusedAttemptId?: string;
  currentAttemptId?: string;
  currentAttemptIds?: string[];
  attemptIds?: string[];
  taskKey?: string;
}) {
  const router = useDesktopPaneRouter();
  const server = getCodexRelayCacheIdentity();
  const ops = useComputerOperations({ listWorkflowAttempts });
  const [open, setOpen] = useState(!!focusedAttemptId);
  const q = useQuery({
    queryKey: ["workflow-stage-history", server, stageId, revision],
    queryFn: () => ops.listWorkflowAttempts(stageId),
    enabled: open,
  });
  return (
    <View>
      <WorkflowDisclosure
        title={botText("历史版本", "View history")}
        open={open}
        onPress={() => setOpen(!open)}
      />
      {open && q.isLoading ? <ActivityIndicator /> : null}
      {open && q.error ? (
        <Text onPress={() => void q.refetch()}>
          {botError(q.error)} · {botText("重试", "Retry")}
        </Text>
      ) : null}
      {open && q.data ? (
        <WorkflowAttemptHistory
          attempts={filterWorkflowHistory(q.data, taskKey, attemptIds)}
          currentAttemptId={currentAttemptId}
          currentAttemptIds={currentAttemptIds}
          focusedAttemptId={focusedAttemptId}
          renderDetails={(a) => (
            <View>
              {a.conversationId ? (
                <BotRow
                  title={botText("查看关联历史会话", "Open linked session")}
                  onPress={() =>
                    router.push({
                      pathname: "/bot-chat/[conversationId]",
                      params: { conversationId: a.conversationId!, fromWorkflowRunId: runId },
                    })
                  }
                />
              ) : null}
              {a.artifacts?.map((artifact, index) => (
                <ArtifactPreview
                  key={artifact.path}
                  attemptId={a.id}
                  attempt={a}
                  index={index}
                  path={artifact.path}
                  size={artifact.size}
                  label={"v" + a.ordinal + " · " + artifact.path}
                />
              ))}
            </View>
          )}
        />
      ) : null}
    </View>
  );
}
