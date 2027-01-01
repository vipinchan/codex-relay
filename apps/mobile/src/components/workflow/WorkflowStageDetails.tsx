import type { WorkflowStagePanels } from "./workflow-run-view-model";
import { BotPrimaryButton, botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { WorkflowAggregateResult } from "./WorkflowAggregateResult";
import { StageInputFiles } from "./WorkflowRunArtifacts";
import { StageHistory } from "./WorkflowRunHistory";
import { WorkflowDisclosure, stageHasAcceptanceDetails, styles } from "./WorkflowRunPrimitives";
import { WorkflowStageAcceptanceDetails } from "./WorkflowStageAcceptanceDetails";
import { WorkflowStageExecutorActions } from "./WorkflowStageExecutorActions";
import { WorkflowStageResults } from "./WorkflowStageResults";
import { WorkflowStageReviewActions } from "./WorkflowStageReviewActions";
import { WorkflowStageTasks } from "./WorkflowStageTasks";
import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";

export function WorkflowStageDetails({
  busy,
  focusedAttemptId,
  focusedStageId,
  historyOnly,
  id,
  inputsOpen,
  instanceOpen,
  instructionOpen,
  commands,
  perform,
  reviewOpen,
  selectedTask,
  setInputsOpen,
  setInstructionOpen,
  setReviewOpen,
  showStage,
  stageSelection,
  theme,
  run,
  panels,
}: Pick<
  WorkflowRunDetailController,
  | "busy"
  | "focusedAttemptId"
  | "focusedStageId"
  | "historyOnly"
  | "id"
  | "inputsOpen"
  | "instanceOpen"
  | "instructionOpen"
  | "commands"
  | "perform"
  | "reviewOpen"
  | "selectedTask"
  | "setInputsOpen"
  | "setInstructionOpen"
  | "setReviewOpen"
  | "showStage"
  | "stageSelection"
  | "theme"
> & { run: WorkflowLightRun; panels: WorkflowStagePanels }) {
  return run.stages.map((stage) =>
    !instanceOpen && !historyOnly && stage.id === stageSelection?.id ? (
      <View key={stage.id} style={selectedTask ? styles.card : styles.stageSection}>
        {!selectedTask && (
          <>
            <WorkflowDisclosure
              title={botText("任务说明", "Stage instructions")}
              open={instructionOpen}
              onPress={() => setInstructionOpen(!instructionOpen)}
            />
            {instructionOpen && (
              <View style={{ gap: 8 }}>
                <Text selectable style={{ color: theme.textSecondary }}>
                  {stage.instructions}
                </Text>
                {!!stage.outputFiles?.length && (
                  <View style={{ gap: 4 }}>
                    <Text style={{ fontWeight: "600" }}>
                      {botText("要求交付的文件", "Required output files")}
                    </Text>
                    {stage.outputFiles.map((path) => (
                      <Text
                        key={path}
                        selectable
                        style={{ color: theme.textSecondary, fontSize: 13 }}
                      >
                        {path}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            )}
          </>
        )}
        <WorkflowStageTasks {...panels.tasks} run={run} stage={stage} />

        {!selectedTask && stage.revisionNote ? (
          <Text>
            {botText("经确认的修改要求", "Approved revision note")}: {stage.revisionNote}
          </Text>
        ) : null}
        <WorkflowStageExecutorActions {...panels.execution} run={run} stage={stage} />
        <WorkflowStageResults {...panels.results} stage={stage} />
        {showStage("artifacts") ? (
          <>
            {stage.attempt?.resultText &&
            (stage.attempt.executorKind === "aggregate" ||
              (!stage.conversationId && !stage.attempt.artifacts?.length)) ? (
              <View style={styles.result}>
                <Text style={styles.heading}>
                  {botText("成果", "Result")} · v{stage.attempt.ordinal}
                </Text>
                {stage.attempt.executorKind === "aggregate" ? (
                  <WorkflowAggregateResult
                    key={stage.attempt.id}
                    text={stage.attempt.resultText}
                    digest={stage.attempt.resultDigest}
                  />
                ) : (
                  <Text selectable>{stage.attempt.resultText}</Text>
                )}
              </View>
            ) : null}
          </>
        ) : null}
        <WorkflowStageReviewActions {...panels.review} run={run} stage={stage} />
        {!selectedTask && !!stage.inputRefs?.length ? (
          <StageInputFiles
            run={run}
            stage={stage}
            open={inputsOpen}
            onPress={() => setInputsOpen(!inputsOpen)}
          />
        ) : null}
        {!selectedTask && (!stage.tasks?.length || stage.attempt) ? (
          stageHasAcceptanceDetails(stage) ? (
            <WorkflowDisclosure
              title={botText("验收要求与记录", "Acceptance")}
              subtitle={
                stage.requireApproval
                  ? botText("人工验收", "Human approval")
                  : botText("自动门禁", "Automatic gate")
              }
              open={reviewOpen}
              onPress={() => setReviewOpen(!reviewOpen)}
            />
          ) : (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 12,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: theme.borderSubtle,
              }}
            >
              <Text style={styles.heading}>{botText("验收方式", "Acceptance method")}</Text>
              <Text style={{ color: theme.textSecondary, fontSize: 13 }}>
                {stage.requireApproval
                  ? botText("人工验收", "Human approval")
                  : botText("自动门禁", "Automatic gate")}
              </Text>
            </View>
          )
        ) : null}
        <WorkflowStageAcceptanceDetails {...panels.acceptance} stage={stage} />
        {!selectedTask ? (
          <>
            {(stage.state === "rejected" || stage.state === "failed") &&
            run.state === "blocked" &&
            stage.attempt?.executorKind === "aggregate" ? (
              <BotPrimaryButton
                label={
                  stage.attempt?.executorKind === "aggregate"
                    ? botText("重新汇总（不重跑任务）", "Re-aggregate without rerunning tasks")
                    : botText("重新执行", "Retry stage")
                }
                disabled={busy}
                onPress={() => void perform(() => commands.controlWorkflowRun("retry"))}
              />
            ) : null}
          </>
        ) : null}
        {showStage("logs") &&
        (stage.attempt ||
          stage.tasks?.length ||
          (focusedStageId === stage.id && focusedAttemptId)) ? (
          <StageHistory
            runId={id}
            stageId={stage.id}
            revision={run.revision}
            focusedAttemptId={focusedStageId === stage.id ? focusedAttemptId : undefined}
            currentAttemptId={stage.attempt?.id}
            currentAttemptIds={stage.tasks?.flatMap((task) =>
              task.attempt?.id ? [task.attempt.id] : [],
            )}
          />
        ) : null}
      </View>
    ) : null,
  );
}
