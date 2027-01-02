import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";
import { WorkflowRunCreator } from "@/components/workflow/WorkflowRunCreator";
export default function NewWorkflowRun() {
  const { templateId, templateVersion, sourceRunId } = useLocalSearchParams<{
    templateId?: string;
    templateVersion?: string;
    sourceRunId?: string;
  }>();
  return (
    <DesktopDetailFrame owner="workflow">
      <WorkflowRunCreator
        sourceRunId={sourceRunId}
        templateId={templateId}
        templateVersion={templateVersion ? Number(templateVersion) : undefined}
      />
    </DesktopDetailFrame>
  );
}
