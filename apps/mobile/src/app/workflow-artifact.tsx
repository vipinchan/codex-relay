import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";
import { WorkflowArtifactScreen } from "@/components/workflow/WorkflowArtifactScreen";
export default function WorkflowArtifact() {
  const { attemptId, index, stage, version, status } = useLocalSearchParams<{
    attemptId?: string;
    index?: string;
    stage?: string;
    version?: string;
    status?: string;
  }>();
  return (
    <DesktopDetailFrame owner="workflow">
    <WorkflowArtifactScreen
      attemptId={attemptId ?? ""}
      index={index === undefined ? -1 : Number(index)}
      stage={stage}
      version={version}
      status={status}
    />
    </DesktopDetailFrame>
  );
}
