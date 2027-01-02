import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";
import { WorkflowTemplateEditor } from "@/components/workflow/WorkflowTemplateEditor";
export default function NewWorkflowTemplate() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return (
    <DesktopDetailFrame owner="workflow">
      <WorkflowTemplateEditor importOpen={mode === "import"} />
    </DesktopDetailFrame>
  );
}
