import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";
import { WorkflowTemplateEditor } from "@/components/workflow/WorkflowTemplateEditor";
export default function WorkflowTemplate() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <DesktopDetailFrame owner="workflow">
      <WorkflowTemplateEditor id={id} />
    </DesktopDetailFrame>
  );
}
