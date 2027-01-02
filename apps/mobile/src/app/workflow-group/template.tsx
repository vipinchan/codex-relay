import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";
import { WorkflowGroupTemplateEditor } from "@/components/workflow/WorkflowGroups";
export default function GroupTemplate() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <DesktopDetailFrame owner="workflow">
      <WorkflowGroupTemplateEditor id={id} />
    </DesktopDetailFrame>
  );
}
