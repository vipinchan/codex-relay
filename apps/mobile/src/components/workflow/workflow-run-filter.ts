export type WorkflowRunFilter =
  | "all"
  | "active"
  | "running"
  | "review"
  | "paused"
  | "completed"
  | "cancelled"
  | "attention"
  | "blocked"
  | "finished"
  | "archived";
export function workflowMatchesFilter(
  state: string,
  filter: WorkflowRunFilter,
  taskPending = 0,
  archived = false,
) {
  if (filter === "archived") return archived;
  if (archived) return false;
  switch (filter) {
    case "all":
      return true;
    case "running":
      return ["running", "pause_requested", "cancel_requested"].includes(state);
    case "review":
      return state === "waiting_review" || taskPending > 0;
    case "paused":
      return state === "paused";
    case "completed":
      return state === "completed";
    case "cancelled":
      return state === "cancelled";
    case "active":
      return ["running", "pause_requested", "cancel_requested", "paused", "draft"].includes(state);
    case "attention":
      return (
        ["waiting_review", "waiting_manual", "waiting_script", "waiting_collaboration"].includes(
          state,
        ) ||
        (["running", "blocked", "paused", "pause_requested"].includes(state) && taskPending > 0)
      );
    case "blocked":
      return state === "blocked";
    case "finished":
      return ["completed", "cancelled"].includes(state);
  }
}

export function workflowPendingReviewCount(run: {
  stages: {
    state?: string;
    attempt?: { resultDigest?: string | null; decision?: string | null } | null;
    tasks?: { state: string }[];
  }[];
}) {
  return run.stages.reduce(
    (sum, s) =>
      sum +
      (s.tasks ?? []).filter((t) => t.state === "waiting_review").length +
      (s.state === "waiting_review" && s.attempt?.resultDigest && !s.attempt.decision ? 1 : 0),
    0,
  );
}
/** Mutually exclusive lane based on instance state, distinct from the actionable-task inbox. */
export function workflowBoardLane(state: string, archived = false) {
  if (archived) return "archived";
  if (state === "draft") return "draft";
  if (state === "blocked") return "blocked";
  if (state === "completed" || state === "cancelled" || state === "paused") return state;
  if (state === "waiting_review") return "review";
  if (["waiting_manual", "waiting_script", "waiting_collaboration"].includes(state))
    return "attention";
  return "running";
}

export type WorkflowTemplateFilter = "all" | "published" | "draft" | "archived";
export function workflowTemplateMatchesFilter(
  item: { publishedVersion: number | null; archivedAt: string | null },
  filter: WorkflowTemplateFilter,
) {
  if (filter === "all") return !item.archivedAt;
  if (filter === "archived") return !!item.archivedAt;
  if (item.archivedAt) return false;
  return filter === "draft" ? item.publishedVersion === null : item.publishedVersion !== null;
}

export type WorkflowTaskFilter = "all" | "active" | "review" | "problem" | "accepted" | "cancelled";
function workflowTaskLane(state: string): Exclude<WorkflowTaskFilter, "all"> {
  if (state === "accepted" || state === "cancelled") return state;
  if (
    ["waiting_review", "waiting_manual", "waiting_script", "waiting_collaboration"].includes(state)
  )
    return "review";
  if (["failed", "rejected", "blocked"].includes(state)) return "problem";
  return "active";
}
export function workflowTaskCounts(tasks: { state: string }[]): Record<WorkflowTaskFilter, number> {
  const counts = { all: tasks.length, active: 0, review: 0, problem: 0, accepted: 0, cancelled: 0 };
  for (const task of tasks) counts[workflowTaskLane(task.state)]++;
  return counts;
}
export function filterWorkflowTasks<T extends { state: string; id: string }>(
  tasks: T[],
  filter: WorkflowTaskFilter,
  focusId?: string,
): T[] {
  return tasks.filter(
    (t) => filter === "all" || t.id === focusId || workflowTaskLane(t.state) === filter,
  );
}
