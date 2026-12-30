import { useLocalSearchParams } from "expo-router";
import { WorkflowTemplateEditor } from "@/components/workflow/WorkflowTemplateEditor";
export default function WorkflowTemplate() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <WorkflowTemplateEditor id={id} />;
}
