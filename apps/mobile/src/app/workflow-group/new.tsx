import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";
import { WorkflowGroupCreator } from "@/components/workflow/WorkflowGroups";
export default function NewGroup() {
  const { templateId } = useLocalSearchParams<{ templateId?: string }>();
  return (
    <DesktopDetailFrame owner="workflow">
      <WorkflowGroupCreator templateId={templateId} />
    </DesktopDetailFrame>
  );
}
