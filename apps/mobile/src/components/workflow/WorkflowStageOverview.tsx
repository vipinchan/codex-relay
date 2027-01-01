import { BotPrimaryButton, BotRow, botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { TextInput, View } from "react-native";
import {
  StageActionRow,
  WorkflowTechnicalDetails,
  stageLabels,
  styles,
  workflowFailureMessage,
} from "./WorkflowRunPrimitives";
import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";
import { currentWorkflowStage, stageArtifactCount } from "./workflow-run-layout";

export function WorkflowStageOverview({
  busy,
  historyOnly,
  id,
  instanceOpen,
  commands,
  perform,
  revisionNote,
  revisionPlan,
  router,
  run,
  selectedTask,
  setRevisionNote,
  setRevisionPlan,
  stageSelection,
  theme,
}: Pick<
  WorkflowRunDetailController,
  | "busy"
  | "historyOnly"
  | "id"
  | "instanceOpen"
  | "commands"
  | "perform"
  | "revisionNote"
  | "revisionPlan"
  | "router"
  | "selectedTask"
  | "setRevisionNote"
  | "setRevisionPlan"
  | "stageSelection"
  | "theme"
> & { run: WorkflowLightRun }) {
  return (
    !instanceOpen &&
    !selectedTask &&
    !historyOnly &&
    stageSelection &&
    ((stage: WorkflowLightRun["stages"][number]) => (
      <View style={styles.stageSection}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: theme.textSecondary }}>
          {stage.id === currentWorkflowStage(run.stages)?.id
            ? botText("当前阶段", "Current stage")
            : botText("所选阶段", "Selected stage")}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={[styles.heading, { flex: 1 }]}>{stage.name}</Text>
          <Text
            style={{
              fontSize: 12,
              fontWeight: "600",
              color:
                stage.state === "accepted"
                  ? theme.success
                  : ["failed", "blocked", "rejected"].includes(stage.state)
                    ? theme.danger
                    : stage.state === "pending" || stage.state === "cancelled"
                      ? theme.textSecondary
                      : theme.accent,
            }}
          >
            {stageLabels[stage.state] ? botText(...stageLabels[stage.state]) : stage.state}
          </Text>
        </View>
        {stage.producerConfig?.name ? (
          <Text style={{ fontSize: 13, color: theme.textSecondary }}>
            {stage.producerConfig.name}
          </Text>
        ) : null}
        {["failed", "blocked", "rejected"].includes(stage.state) &&
        (stage.blockReason || stage.attempt?.reason) ? (
          <View style={{ gap: 4 }}>
            <Text style={{ color: theme.danger, fontSize: 13 }}>
              {workflowFailureMessage(
                stage.blockReason || stage.attempt?.reason || "",
                stage.state,
              )}
            </Text>
            <WorkflowTechnicalDetails>
              <Text selectable>
                {[stage.blockReason, stage.attempt?.reason]
                  .filter(Boolean)
                  .filter((v, i, a) => a.indexOf(v) === i)
                  .join("\n")}
              </Text>
            </WorkflowTechnicalDetails>
          </View>
        ) : null}

        {!!stage.pendingQuestions?.length && (
          <View style={{ gap: 6 }}>
            <Text style={{ fontWeight: "600", color: theme.accent }}>
              {botText("等待你确认", "Waiting for your input")}
            </Text>
            {stage.pendingQuestions.map((question, index) => (
              <Text key={index}>{question}</Text>
            ))}
          </View>
        )}

        {stage.tasks?.length && !!stageArtifactCount(stage) ? (
          <Text style={{ fontSize: 13, color: theme.textSecondary }}>
            {stageArtifactCount(stage)} {botText("份产物", "files")}
          </Text>
        ) : null}
        {stage.conversationId ? (
          stage.state === "waiting_collaboration" && run.state === "waiting_collaboration" ? (
            <BotPrimaryButton
              label={botText("继续阶段对话", "Continue stage conversation")}
              onPress={() =>
                router.push({
                  pathname: "/bot-chat/[conversationId]",
                  params: {
                    conversationId: stage.conversationId!,
                    fromWorkflowRunId: id,
                  },
                })
              }
            />
          ) : (
            <StageActionRow
              title={
                stage.state === "waiting_collaboration"
                  ? botText("继续阶段对话", "Continue stage conversation")
                  : botText("查看节点会话", "View stage session")
              }
              onPress={() =>
                router.push({
                  pathname: "/bot-chat/[conversationId]",
                  params: {
                    conversationId: stage.conversationId!,
                    fromWorkflowRunId: id,
                  },
                })
              }
            />
          )
        ) : null}
        <>
          {stage.state === "blocked" &&
          !stage.tasks?.length &&
          ["blocked", "cancel_requested"].includes(run.state) ? (
            <>
              {(
                stage.attempt?.review?.phase === "blocked"
                  ? stage.attempt.review.threadId && stage.attempt.review.turnId
                  : stage.attempt?.phase === "blocked" &&
                    stage.attempt.threadId &&
                    stage.attempt.turnId
              ) ? (
                <BotPrimaryButton
                  disabled={busy}
                  label={botText("核对原 Codex Turn", "Reconcile original Codex Turn")}
                  onPress={() => void perform(() => commands.controlWorkflowRun("reconcile"))}
                />
              ) : (
                <Text style={{ color: theme.danger }}>
                  {botText(
                    "原执行回执缺失，禁止直接重试。",
                    "Original execution receipt is missing; retry is disabled.",
                  )}
                </Text>
              )}
            </>
          ) : null}
          {run.state === "blocked" &&
          ["rejected", "failed"].includes(stage.state) &&
          stage.attempt?.executorKind !== "aggregate" ? (
            <BotPrimaryButton
              label={
                stage.state === "failed"
                  ? botText("重新执行本阶段", "Retry stage")
                  : botText("根据意见返工", "Resume revision")
              }
              disabled={busy}
              onPress={() => void perform(() => commands.controlWorkflowRun("retry"))}
            />
          ) : null}
          {!run.archivedAt &&
          stage.state === "accepted" &&
          [
            "completed",
            "waiting_review",
            "waiting_manual",
            "waiting_script",
            "paused",
            "blocked",
          ].includes(run.state) ? (
            <StageActionRow
              title={botText("修订本阶段，查看影响", "Revise stage and preview impact")}
              disabled={busy}
              onPress={() =>
                void perform(async () => {
                  setRevisionPlan(await commands.previewWorkflowRevision(stage.id));
                  setRevisionNote("");
                })
              }
            />
          ) : null}
          {revisionPlan?.stageId === stage.id ? (
            <View style={styles.result}>
              <Text style={styles.heading}>
                {botText(
                  "影响范围（旧成果保留，仅失效）",
                  "Impact (prior results retained but superseded)",
                )}
              </Text>
              {revisionPlan.affected.map((a) => (
                <Text key={a.stageId}>
                  {a.name} · {stageLabels[a.state] ? botText(...stageLabels[a.state]) : a.state}
                </Text>
              ))}
              <TextInput
                accessibilityLabel="修改要求"
                value={revisionNote}
                onChangeText={setRevisionNote}
                multiline
                placeholder={botText("输入新的明确要求", "Enter the revised requirements")}
                style={[styles.input, { color: theme.text, backgroundColor: theme.background }]}
              />
              <BotPrimaryButton
                label={botText("确认失效并重新执行", "Confirm invalidation and rerun")}
                disabled={
                  busy || !revisionNote.trim() || revisionPlan.expectedRevision !== run.revision
                }
                onPress={() =>
                  void perform(async () => {
                    await commands.applyWorkflowRevision({
                      stageId: stage.id,
                      expectedRevision: revisionPlan.expectedRevision,
                      note: revisionNote,
                    });
                    setRevisionPlan(null);
                    setRevisionNote("");
                  })
                }
              />
              <BotRow
                title={botText("取消修订", "Cancel revision")}
                onPress={() => setRevisionPlan(null)}
              />
            </View>
          ) : null}
        </>
      </View>
    ))(stageSelection)
  );
}
