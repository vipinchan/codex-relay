import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";
import { WorkflowArtifactScreen } from "@/components/workflow/WorkflowArtifactScreen";
export default function WorkflowArtifact() {
  const { attemptId, materialRunId, index, stage, version, status } = useLocalSearchParams<{
    attemptId?: string;
    materialRunId?: string;
    index?: string;
    stage?: string;
    version?: string;
    status?: string;
  }>();
  return (
    <DesktopDetailFrame owner="workflow">
      <WorkflowArtifactScreen
        attemptId={attemptId ?? ""}
        materialRunId={materialRunId}
        index={index === undefined ? -1 : Number(index)}
        stage={stage}
        version={version}
        status={status}
      />
    </DesktopDetailFrame>
  );
}
