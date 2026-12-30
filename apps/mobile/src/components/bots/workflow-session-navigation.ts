type WorkflowSessionTarget = {
  runId: string;
  stageId: string;
  attemptId: string;
  taskId?: string | null;
};

export function workflowSessionReturn(
  target: WorkflowSessionTarget,
  originRunId: string | undefined,
  canGoBack: boolean,
) {
  if (originRunId === target.runId && canGoBack) return { action: "back" } as const;
  return {
    action: "replace",
    href: {
      pathname: "/workflow-run/[id]",
      params: {
        id: target.runId,
        stageId: target.stageId,
        attemptId: target.attemptId,
        ...(target.taskId ? { taskId: target.taskId } : {}),
      },
    },
  } as const;
}
