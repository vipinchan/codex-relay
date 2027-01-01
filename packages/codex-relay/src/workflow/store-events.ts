import { type FanoutTaskState } from "../workflow-light-fanout.js";
import { WorkflowLightConflict, type Tx } from "./store-support.js";

export async function appendRunEvent(
  tx: Tx,
  runId: string,
  revision: number,
  type: string,
  stageId: string | null,
  attemptId: string | null,
  detail: Record<string, unknown>,
) {
  await tx
    .prepare(
      "INSERT INTO workflow_light_events(run_id,revision,type,stage_id,attempt_id,detail_json,created_at) VALUES(?,?,?,?,?,?,?)",
    )
    .run(
      runId,
      revision,
      type,
      stageId,
      attemptId,
      JSON.stringify(detail),
      new Date().toISOString(),
    );
}

export async function setTaskState(
  tx: Tx,
  taskId: string,
  attemptId: string,
  state: FanoutTaskState,
) {
  const row = await tx
    .prepare(
      "UPDATE workflow_light_task_runs SET state=? WHERE id=? AND current_attempt_id=? RETURNING id",
    )
    .get(state, taskId, attemptId);
  if (!row) throw new WorkflowLightConflict("Task attempt no longer current.");
}
