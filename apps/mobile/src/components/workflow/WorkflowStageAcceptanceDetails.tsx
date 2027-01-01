import { BotRow, botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  WorkflowTechnicalDetails,
  stageHasAcceptanceDetails,
  styles,
} from "./WorkflowRunPrimitives";
import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";

export function WorkflowStageAcceptanceDetails({
  id,
  router,
  showStage,
  stage,
  theme,
}: Pick<WorkflowRunDetailController, "id" | "router" | "showStage" | "theme"> & {
  stage: WorkflowLightRun["stages"][number];
}) {
  return showStage("review") && stageHasAcceptanceDetails(stage) ? (
    <>
      {stage.reviewer?.criteria ? (
        <View style={styles.result}>
          <Text style={{ fontWeight: "600" }}>{botText("审核标准", "Review criteria")}</Text>
          <Text selectable>{stage.reviewer.criteria}</Text>
        </View>
      ) : null}
      {stage.validatorId && !stage.attempt?.machineEvidence ? (
        <Text style={{ color: theme.textSecondary, fontSize: 13 }}>
          {botText("机器校验", "Machine validation")} · {botText("尚未执行", "Not run yet")}
        </Text>
      ) : null}
      {stage.attempt?.machineEvidence ? (
        <View style={styles.result}>
          <Text style={styles.heading}>
            {botText("机器校验", "Machine validation")} ·{" "}
            {stage.attempt.machineEvidence.decision === "pass"
              ? botText("通过", "Passed")
              : botText("失败", "Failed")}
          </Text>
          <Text>
            {stage.attempt.machineEvidence.validatorId} · {stage.attempt.machineEvidence.reason}
          </Text>
          <WorkflowTechnicalDetails>
            <Text selectable style={{ fontSize: 11, color: theme.textSecondary }}>
              SHA256 {stage.attempt.machineEvidence.targetDigest}
            </Text>
          </WorkflowTechnicalDetails>
        </View>
      ) : null}
      {stage.attempt?.review ? (
        <View style={styles.result}>
          <Text style={styles.heading}>
            {botText("独立 Reviewer 审核", "Independent Reviewer review")} ·{" "}
            {stage.attempt.review.decision
              ? stage.attempt.review.decision === "pass"
                ? botText("通过", "Passed")
                : botText("驳回", "Rejected")
              : stage.attempt.review.phase}
          </Text>
          {stage.attempt.review.reason ? <Text>{stage.attempt.review.reason}</Text> : null}
          <WorkflowTechnicalDetails>
            <Text selectable style={{ fontSize: 11, color: theme.textSecondary }}>
              SHA256 {stage.attempt.review.targetDigest}
            </Text>
          </WorkflowTechnicalDetails>
          {stage.attempt.review.threadId ? (
            <BotRow
              title={botText("查看 Reviewer 会话", "View Reviewer session")}
              onPress={() =>
                router.push({
                  pathname: "/bot-chat/[conversationId]",
                  params: {
                    conversationId: stage.attempt!.review!.conversationId,
                    fromWorkflowRunId: id,
                  },
                })
              }
            />
          ) : null}
        </View>
      ) : null}
      {stage.requireApproval && stage.attempt?.decision ? (
        <View
          style={{
            paddingVertical: 10,
            gap: 4,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: theme.borderSubtle,
          }}
        >
          <Text
            style={{
              fontWeight: "600",
              color: stage.attempt.decision === "approve" ? theme.success : theme.danger,
            }}
          >
            {botText("人工验收", "Human approval")} ·{" "}
            {stage.attempt.decision === "approve"
              ? botText("已通过", "Accepted")
              : botText("已驳回", "Rejected")}{" "}
            · v{stage.attempt.ordinal}
          </Text>
          {stage.attempt.reason ? (
            <Text style={{ fontSize: 13 }}>{stage.attempt.reason}</Text>
          ) : null}
        </View>
      ) : null}
    </>
  ) : null;
}
