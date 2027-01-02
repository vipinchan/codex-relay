import type { WorkflowLightRun } from "codex-relay/api-schema";

type Attempt = NonNullable<WorkflowLightRun["stages"][number]["attempt"]>;
export type WorkflowReviewInboxItem = {
  runId: string;
  runName: string;
  stageId: string;
  stageName: string;
  taskId?: string;
  taskName?: string;
  attemptId: string;
  ordinal: number;
  artifactCount: number;
};

function pendingAttempt(attempt: Attempt | null): attempt is Attempt {
  return (
    !!attempt &&
    attempt.phase === "terminal" &&
    !!attempt.resultDigest &&
    !attempt.decision &&
    !attempt.supersededAt
  );
}

/** Derived from canonical run/attempt state. No duplicate approval store or synthetic session. */
export function workflowReviewInbox(
  runs: WorkflowLightRun[],
  runId?: string,
): WorkflowReviewInboxItem[] {
  return runs.flatMap((run) => {
    if (
      run.archivedAt ||
      (runId && run.id !== runId) ||
      !["running", "waiting_review", "blocked", "paused", "pause_requested"].includes(run.state)
    )
      return [];
    return run.stages.flatMap((stage) => {
      const result: WorkflowReviewInboxItem[] = [];
      const item = (attempt: Attempt) => ({
        runId: run.id,
        runName: run.name,
        stageId: stage.id,
        stageName: stage.name,
        attemptId: attempt.id,
        ordinal: attempt.ordinal,
        artifactCount: attempt.artifacts?.length ?? 0,
      });
      if (
        ["waiting_review", "paused"].includes(run.state) &&
        stage.state === "waiting_review" &&
        pendingAttempt(stage.attempt)
      )
        result.push(item(stage.attempt));
      for (const task of stage.tasks ?? []) {
        if (task.state === "waiting_review" && pendingAttempt(task.attempt))
          result.push({ ...item(task.attempt), taskId: task.id, taskName: task.name });
      }
      return result;
    });
  });
}
