import { useLocalSearchParams } from "expo-router";
import { WorkflowTemplateEditor } from "@/components/workflow/WorkflowTemplateEditor";
export default function NewWorkflowTemplate() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return <WorkflowTemplateEditor importOpen={mode === "import"} />;
}
