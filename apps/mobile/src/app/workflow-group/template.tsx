import { useLocalSearchParams } from "expo-router";
import { WorkflowGroupTemplateEditor } from "@/components/workflow/WorkflowGroups";
export default function GroupTemplate() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <WorkflowGroupTemplateEditor id={id} />;
}
