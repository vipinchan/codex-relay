import { WorkflowAggregateResult } from "./WorkflowAggregateResult";
import { useState, type ReactNode } from "react";
import type { WorkflowLightHistoryAttempt } from "codex-relay/api-schema";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/use-theme";
import { botText } from "@/components/bots/bot-ui";

export function WorkflowAttemptHistory({
  attempts,
  focusedAttemptId,
  currentAttemptId,
  renderDetails,
}: {
  attempts: WorkflowLightHistoryAttempt[];
  focusedAttemptId?: string;
  currentAttemptId?: string;
  renderDetails?: (attempt: WorkflowLightHistoryAttempt) => ReactNode;
}) {
  const theme = useTheme();
  const [technicalId, setTechnicalId] = useState<string | null>(null);
  return (
    <View style={{ gap: 12, padding: 8 }}>
      {[...attempts]
        .sort(
          (a, b) =>
            Number(b.id === currentAttemptId) - Number(a.id === currentAttemptId) ||
            (a.taskKey || b.taskKey
              ? (a.taskKey ?? "").localeCompare(b.taskKey ?? "") || b.ordinal - a.ordinal
              : b.ordinal - a.ordinal),
        )
        .map((a) => {
          const statusColor = a.supersededAt
            ? theme.textSecondary
            : a.decision === "approve"
              ? theme.success
              : a.decision === "reject" || a.phase === "failed"
                ? theme.danger
                : theme.accent;
          return (
            <View
              key={a.id}
              style={{
                gap: 8,
                padding: 12,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: theme.borderSubtle,
                backgroundColor: theme.background,
                ...(focusedAttemptId === a.id
                  ? { borderWidth: 1, borderColor: theme.accent, padding: 8 }
                  : {}),
              }}
            >
              {focusedAttemptId === a.id ? (
                <Text>{botText("当前关联会话版本", "Linked session version")}</Text>
              ) : null}
              <Text style={{ fontWeight: "600", color: statusColor, fontSize: 14 }}>
                {a.id === currentAttemptId ? botText("当前版本", "Current version") + " · " : ""}
                {a.taskKey ? a.taskKey + " · " : ""}v{a.ordinal} ·{" "}
                {a.supersededAt
                  ? botText("已失效（保留历史）", "Superseded")
                  : a.decision === "approve"
                    ? botText("已通过", "Accepted")
                    : a.decision === "reject"
                      ? botText("已驳回", "Rejected")
                      : a.phase === "failed"
                        ? botText("失败", "Failed")
                        : a.phase === "blocked"
                          ? botText("待核对", "Blocked")
                          : a.phase === "terminal"
                            ? botText("待审核", "Review")
                            : botText("执行中", "Running")}
              </Text>
              {renderDetails?.(a)}
              {a.resultText ? (
                a.executorKind === "aggregate" ? (
                  <WorkflowAggregateResult text={a.resultText} digest={a.resultDigest} />
                ) : (
                  <Text selectable>{a.resultText}</Text>
                )
              ) : null}
              {a.reason ? (
                <Text style={{ fontSize: 13 }}>
                  {botText("验收意见", "Review feedback")}: {a.reason}
                </Text>
              ) : null}
              {a.supersededReason ? (
                <Text style={{ fontSize: 13, color: theme.textSecondary }}>
                  {botText("失效原因", "Superseded because")}: {a.supersededReason}
                </Text>
              ) : null}
              {a.machineEvidence ? (
                <>
                  <Text style={{ fontSize: 12, color: theme.textSecondary }}>
                    {botText("机器校验", "Machine validation")} ·{" "}
                    {a.machineEvidence.decision === "pass"
                      ? botText("通过", "Passed")
                      : botText("未通过", "Not passed")}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: technicalId === a.id }}
                    onPress={() => setTechnicalId(technicalId === a.id ? null : a.id)}
                  >
                    <Text style={{ fontSize: 11, color: theme.textSecondary }}>
                      {technicalId === a.id
                        ? botText("收起技术详情", "Hide details")
                        : botText("技术详情 ›", "Technical details ›")}
                    </Text>
                  </Pressable>
                  {technicalId === a.id ? (
                    <Text selectable style={{ fontSize: 11, color: theme.textSecondary }}>
                      {a.machineEvidence.validatorId}: {a.machineEvidence.decision} ·{" "}
                      {a.machineEvidence.targetDigest}
                    </Text>
                  ) : null}
                </>
              ) : null}
            </View>
          );
        })}
    </View>
  );
}
