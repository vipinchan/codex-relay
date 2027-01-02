import { useLocalSearchParams } from "expo-router";
import { WorkflowHome } from "@/components/workflow/WorkflowHome";
export default function WorkflowRoute() {
  const { mode, attention } = useLocalSearchParams<{ mode?: string; attention?: string }>();
  return (
    <WorkflowHome
      initialMode={mode === "templates" ? "templates" : mode === "runs" ? "runs" : undefined}
      initialAttention={attention === "1"}
    />
  );
}
