import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";
import { WorkflowRunDetail } from "@/components/workflow/WorkflowRunDetail";
export default function WorkflowRun() {
  const { id, stageId, taskId, attemptId, review } = useLocalSearchParams<{
    id: string;
    stageId?: string;
    taskId?: string;
    attemptId?: string;
    review?: string;
  }>();
  return (
    <DesktopDetailFrame owner="workflow">
      <WorkflowRunDetail
        id={id}
        focusedStageId={stageId}
        focusedTaskId={taskId}
        focusedAttemptId={attemptId}
        focusedReview={review === "1"}
      />
    </DesktopDetailFrame>
  );
}
