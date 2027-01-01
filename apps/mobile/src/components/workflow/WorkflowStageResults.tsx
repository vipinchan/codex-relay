import { botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { View } from "react-native";
import { ArtifactPreview } from "./WorkflowRunArtifacts";
import { WorkflowTechnicalDetails, styles } from "./WorkflowRunPrimitives";
import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";

export function WorkflowStageResults({
  showStage,
  stage,
  theme,
}: Pick<WorkflowRunDetailController, "showStage" | "theme"> & {
  stage: WorkflowLightRun["stages"][number];
}) {
  return showStage("artifacts") ? (
    <View style={{ gap: 8 }}>
      <Text style={styles.heading}>
        {botText("阶段成果", "Stage deliverables")}
        {stage.attempt?.artifacts?.length ? " · " + stage.attempt.artifacts.length : ""}
      </Text>
      {stage.attempt?.artifacts?.map((f, i) => (
        <ArtifactPreview
          key={f.path}
          attemptId={stage.attempt!.id}
          attempt={stage.attempt!}
          stage={stage.name}
          index={i}
          path={f.path}
          size={f.size}
        />
      ))}
      {!stage.attempt?.artifacts?.length && !stage.attempt?.resultText && !stage.tasks?.length ? (
        <Text style={{ fontSize: 13, color: theme.textSecondary }}>
          {botText("暂无成果", "No deliverables yet")}
        </Text>
      ) : null}
      {!stage.attempt?.artifacts?.length &&
      !!stage.attempt?.resultText &&
      stage.conversationId &&
      stage.attempt.executorKind !== "aggregate" ? (
        <Text style={{ fontSize: 13, color: theme.textSecondary }}>
          {botText("文本成果已记录于节点会话", "Text result is in the stage session")}
        </Text>
      ) : null}
      {stage.attempt?.exitCode != null ? (
        <WorkflowTechnicalDetails>
          <Text selectable>
            Exit code: {stage.attempt.exitCode}
            {stage.attempt.stderr ? " · " + stage.attempt.stderr : ""}
          </Text>
        </WorkflowTechnicalDetails>
      ) : null}
    </View>
  ) : null;
}
