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
  currentAttemptIds,
  renderDetails,
}: {
  attempts: WorkflowLightHistoryAttempt[];
  focusedAttemptId?: string;
  currentAttemptId?: string;
  currentAttemptIds?: string[];
  renderDetails?: (attempt: WorkflowLightHistoryAttempt) => ReactNode;
}) {
  const theme = useTheme();
  const [technicalId, setTechnicalId] = useState<string | null>(null);
  const isCurrent = (id: string) =>
    id === currentAttemptId || (currentAttemptIds ?? []).includes(id);
  return (
    <View style={{ gap: 12, padding: 8 }}>
      {[...attempts]
        .sort(
          (a, b) =>
            Number(isCurrent(b.id)) - Number(isCurrent(a.id)) ||
            (a.taskKey || b.taskKey
              ? (a.taskKey ?? "").localeCompare(b.taskKey ?? "") || b.ordinal - a.ordinal
              : b.ordinal - a.ordinal),
        )
        .map((a) => {
          const failed =
            a.phase === "failed" || (a.phase === "terminal" && !a.resultDigest && !a.decision);
          const cancelled = !a.decision && /cancelled before submission/i.test(a.reason ?? "");
          const statusColor =
            a.supersededAt || cancelled
              ? theme.textSecondary
              : a.decision === "approve"
                ? theme.success
                : a.decision === "reject" || failed || a.phase === "blocked"
                  ? theme.danger
                  : theme.accent;
          const label = a.supersededAt
            ? botText("已失效（保留历史）", "Superseded")
            : a.decision === "approve"
              ? botText("已通过", "Accepted")
              : a.decision === "reject"
                ? botText("已驳回", "Rejected")
                : cancelled
                  ? botText("已取消", "Cancelled")
                  : failed
                    ? botText("执行未成功", "Execution unsuccessful")
                    : a.phase === "blocked"
                      ? botText("待核对", "Blocked")
                      : a.phase === "terminal"
                        ? botText("待验收", "Awaiting review")
                        : a.phase === "waiting_collaboration"
                          ? botText("待协作", "Awaiting collaboration")
                          : a.phase === "waiting_manual"
                            ? botText("待人工提交", "Awaiting manual result")
                            : a.phase === "waiting_script"
                              ? botText("待批准脚本", "Script approval required")
                              : botText("执行中", "Running");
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
                {isCurrent(a.id) ? botText("当前版本", "Current version") + " · " : ""}
                {a.taskKey ? a.taskKey + " · " : ""}v{a.ordinal} · {label}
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
                  {a.decision
                    ? botText("验收意见", "Review feedback")
                    : botText("执行说明", "Execution details")}
                  :{" "}
                  {!a.decision &&
                  a.reason.includes("Turn failed or required output was unavailable")
                    ? botText(
                        "执行失败或未生成要求的成果。",
                        "Execution failed or required deliverables were unavailable.",
                      )
                    : a.reason}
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
