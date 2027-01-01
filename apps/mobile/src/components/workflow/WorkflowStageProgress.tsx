import { BotRow, botText } from "@/components/bots/bot-ui";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { View } from "react-native";
import { WorkflowDisclosure, stageLabels } from "./WorkflowRunPrimitives";
import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";
import { workflowStageProgressColor } from "./workflow-presentation";
import { currentWorkflowStage } from "./workflow-run-layout";

export function WorkflowStageProgress({
  desktop,
  instanceOpen,
  run,
  selectStage,
  selectedStageId,
  selectedTask,
  setStagesOpen,
  stagesOpen,
  theme,
}: Pick<
  WorkflowRunDetailController,
  | "desktop"
  | "instanceOpen"
  | "selectStage"
  | "selectedStageId"
  | "selectedTask"
  | "setStagesOpen"
  | "stagesOpen"
  | "theme"
> & { run: WorkflowLightRun }) {
  return (
    !instanceOpen &&
    !selectedTask &&
    !desktop && (
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {run.stages.map((st) => (
            <View
              key={st.id}
              style={{
                flex: 1,
                height: 5,
                borderRadius: 3,
                backgroundColor: workflowStageProgressColor(st.state, theme),
              }}
            />
          ))}
        </View>
        <WorkflowDisclosure
          title={
            botText("阶段进度", "Stage progress") +
            " · " +
            run.stages.filter((st) => st.state === "accepted").length +
            "/" +
            run.stages.length
          }
          open={stagesOpen}
          onPress={() => setStagesOpen(!stagesOpen)}
        />
        {!desktop && stagesOpen ? (
          <>
            {run.stages.map((stage, index) => (
              <BotRow
                key={stage.id}
                compact
                title={stage.name}
                subtitle={[
                  stage.producerConfig?.name,
                  stage.executorKind === "manual"
                    ? botText("人工", "Manual")
                    : stage.executorKind === "script"
                      ? botText("脚本", "Script")
                      : botText("BOT 执行", "BOT execution"),
                  stage.attempt ? "v" + stage.attempt.ordinal : undefined,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      maxWidth: 114,
                    }}
                  >
                    <Text
                      numberOfLines={2}
                      style={{
                        fontSize: 11,
                        fontWeight: "600",
                        color:
                          stage.state === "accepted"
                            ? theme.success
                            : stage.state === "blocked" ||
                                stage.state === "failed" ||
                                stage.state === "rejected"
                              ? theme.danger
                              : stage.state === "pending" || stage.state === "cancelled"
                                ? theme.textSecondary
                                : theme.accent,
                      }}
                    >
                      {stageLabels[stage.state]
                        ? botText(...stageLabels[stage.state])
                        : stage.state}
                    </Text>
                    <Icon name="chevronRight" size={15} tintColor={theme.textSecondary} />
                  </View>
                }
                leading={
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor:
                        stage.state === "accepted"
                          ? theme.successSoft
                          : ["failed", "blocked", "rejected"].includes(stage.state)
                            ? theme.dangerSoft
                            : stage.state === "pending" || stage.state === "cancelled"
                              ? theme.backgroundSelected
                              : theme.accentSoft,
                    }}
                  >
                    <Text
                      style={{
                        fontWeight: "600",
                        color:
                          stage.state === "accepted"
                            ? theme.success
                            : ["failed", "blocked", "rejected"].includes(stage.state)
                              ? theme.danger
                              : theme.accent,
                      }}
                    >
                      {stage.state === "accepted" ? "✓" : index + 1}
                    </Text>
                  </View>
                }
                onPress={() => {
                  selectStage(stage.id);
                }}
              />
            ))}
          </>
        ) : null}

        {selectedStageId && selectedStageId !== currentWorkflowStage(run.stages)?.id && (
          <BotRow
            compact
            title={botText("返回当前节点", "Return to current stage")}
            onPress={() => selectStage()}
          />
        )}
      </View>
    )
  );
}
