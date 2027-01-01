import { BotRow, botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { Pressable, ScrollView } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { currentWorkflowStage } from "./workflow-run-layout";
import { stageLabels } from "./WorkflowRunPrimitives";

import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";

export function WorkflowStageSidebar({
  desktop,
  instanceOpen,
  run,
  selectStage,
  selectedStageId,
  selectedTask,
  stageSelection,
  theme,
}: Pick<
  WorkflowRunDetailController,
  | "desktop"
  | "instanceOpen"
  | "run"
  | "selectStage"
  | "selectedStageId"
  | "selectedTask"
  | "stageSelection"
  | "theme"
>) {
  return desktop && run && !instanceOpen && !selectedTask ? (
    <ScrollView
      accessibilityLabel={botText("阶段导航", "Stage navigation")}
      style={{
        width: 214,
        flexGrow: 0,
        flexShrink: 0,
        backgroundColor: theme.backgroundAlt,
        borderRightWidth: StyleSheet.hairlineWidth,
        borderRightColor: theme.borderSubtle,
      }}
      contentContainerStyle={{ padding: 12, gap: 7 }}
    >
      <Text
        style={{
          fontSize: 13,
          fontWeight: "600",
          color: theme.textSecondary,
          marginBottom: 8,
        }}
      >
        {botText("执行阶段", "Stages")} · {run.stages.filter((s) => s.state === "accepted").length}/
        {run.stages.length}
      </Text>
      {selectedStageId && selectedStageId !== currentWorkflowStage(run.stages)?.id && (
        <BotRow
          compact
          title={botText("返回当前节点", "Return to current stage")}
          onPress={() => selectStage()}
        />
      )}
      {run.stages.map((stage, index) => (
        <Pressable
          key={stage.id}
          accessibilityRole="button"
          accessibilityLabel={botText("选择阶段", "Select stage") + " " + stage.name}
          accessibilityState={{ selected: stage.id === stageSelection?.id }}
          onPress={() => {
            selectStage(stage.id);
          }}
          style={{
            padding: 11,
            gap: 4,
            borderRadius: 8,
            backgroundColor:
              stage.id === stageSelection?.id ? theme.backgroundSelected : theme.background,
          }}
        >
          <Text
            style={{
              fontWeight: "600",
              color: stage.id === stageSelection?.id ? theme.accent : theme.text,
            }}
          >
            {index + 1}. {stage.name}
          </Text>
          <Text
            style={{
              fontSize: 12,
              color:
                stage.state === "accepted"
                  ? theme.success
                  : ["blocked", "failed", "rejected"].includes(stage.state)
                    ? theme.danger
                    : theme.textSecondary,
            }}
          >
            {stageLabels[stage.state] ? botText(...stageLabels[stage.state]) : stage.state}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  ) : null;
}
