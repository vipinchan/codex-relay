import { WorkflowRevisionPreviewSchema } from "../api-schema.js";
import { appendRunEvent } from "./store-events.js";
import type { createExecutionCoreStore } from "./store-execution-core.js";
import { WorkflowLightConflict, type DB, type Tx } from "./store-support.js";

export function createRevisionsStore(
  db: DB,
  executionCore: Pick<ReturnType<typeof createExecutionCoreStore>, "reserve">,
) {
  const { reserve } = executionCore;
  async function revisionPreviewIn(tx: Tx, id: string, stageId: string, expectedRevision?: number) {
    const r = await tx
      .prepare("SELECT state,revision FROM workflow_light_runs WHERE id=? AND archived_at IS NULL")
      .get(id);
    if (
      !r ||
      (expectedRevision !== undefined && Number(r.revision) !== expectedRevision) ||
      ![
        "completed",
        "waiting_review",
        "waiting_manual",
        "waiting_script",
        "paused",
        "blocked",
      ].includes(String(r.state))
    )
      throw new WorkflowLightConflict(
        "Run must be at a safe boundary and unchanged before revising.",
      );
    const target = await tx
      .prepare("SELECT position,state FROM workflow_light_stages WHERE id=? AND run_id=?")
      .get(stageId, id);
    if (!target || target.state !== "accepted")
      throw new WorkflowLightConflict("Select an accepted stage to revise.");
    const rows = await tx
      .prepare(
        "SELECT s.id,s.position,s.definition_json,s.state,a.id attempt_id,a.result_digest,a.phase,v.phase reviewer_phase FROM workflow_light_stages s LEFT JOIN workflow_light_attempts a ON s.current_attempt_id=a.id LEFT JOIN workflow_light_reviews v ON a.id=v.attempt_id WHERE s.run_id=? AND s.position>=? ORDER BY s.position",
      )
      .all(id, target.position);
    if (
      rows.some(
        (row) =>
          ["reserved", "sent_unknown", "acknowledged", "blocked"].includes(String(row.phase)) ||
          ["reserved", "sent_unknown", "acknowledged", "blocked"].includes(
            String(row.reviewer_phase),
          ),
      )
    )
      throw new WorkflowLightConflict(
        "An affected attempt has an unknown or in-flight native execution. Reconcile it first.",
      );
    const tasks = await tx
      .prepare(
        "SELECT t.id,t.state,a.phase,v.phase reviewer_phase FROM workflow_light_task_runs t JOIN workflow_light_stages s ON s.id=t.stage_id LEFT JOIN workflow_light_attempts a ON a.id=t.current_attempt_id LEFT JOIN workflow_light_reviews v ON v.attempt_id=a.id WHERE s.run_id=? AND s.position>=? AND t.superseded_at IS NULL",
      )
      .all(id, target.position);
    if (
      tasks.some(
        (t) =>
          [
            "reserved",
            "sent_unknown",
            "acknowledged",
            "running",
            "reviewing",
            "blocked",
            "cancel_requested",
          ].includes(String(t.state)) ||
          ["reserved", "sent_unknown", "acknowledged", "blocked"].includes(String(t.phase)) ||
          ["reserved", "sent_unknown", "acknowledged", "blocked"].includes(
            String(t.reviewer_phase),
          ),
      )
    )
      throw new WorkflowLightConflict(
        "An affected parallel task has in-flight or unknown execution; reconcile first.",
      );
    return WorkflowRevisionPreviewSchema.parse({
      runId: id,
      expectedRevision: Number(r.revision),
      stageId,
      affected: rows.map((row) => ({
        stageId: row.id,
        name: JSON.parse(String(row.definition_json)).name,
        position: row.position,
        state: row.state,
        attemptId: row.attempt_id ?? null,
        resultDigest: row.result_digest ?? null,
      })),
    });
  }

  async function previewRevision(id: string, stageId: string) {
    return db.transaction(async (tx) => revisionPreviewIn(tx, id, stageId))();
  }

  async function applyRevision(
    id: string,
    stageId: string,
    expectedRevision: number,
    note: string,
  ) {
    return db.transaction(async (tx) => {
      const preview = await revisionPreviewIn(tx, id, stageId, expectedRevision);
      await appendRunEvent(tx, id, expectedRevision, "revision_confirmed", stageId, null, {
        note,
        affectedStageIds: preview.affected.map((s) => s.stageId),
      });
      const now = new Date().toISOString();
      for (const affected of preview.affected) {
        const currentTasks = await tx
          .prepare(
            "SELECT id,current_attempt_id FROM workflow_light_task_runs WHERE stage_id=? AND superseded_at IS NULL ORDER BY position",
          )
          .all(affected.stageId);
        let archivedPosition = Number(
          (
            await tx
              .prepare("SELECT MIN(position) p FROM workflow_light_task_runs WHERE stage_id=?")
              .get(affected.stageId)
          )?.p ?? 0,
        );
        archivedPosition = Math.min(-1, archivedPosition) - 1;
        for (const task of currentTasks) {
          if (task.current_attempt_id)
            await tx
              .prepare(
                "UPDATE workflow_light_attempts SET superseded_at=?,superseded_reason=? WHERE id=? AND superseded_at IS NULL",
              )
              .run(now, note, task.current_attempt_id);
          await tx
            .prepare(
              "UPDATE workflow_light_task_runs SET superseded_at=?,current_attempt_id=NULL,state='cancelled',position=? WHERE id=?",
            )
            .run(now, archivedPosition--, task.id);
        }
        if (affected.attemptId)
          await tx
            .prepare(
              "UPDATE workflow_light_attempts SET superseded_at=?,superseded_reason=? WHERE id=? AND superseded_at IS NULL",
            )
            .run(now, note, affected.attemptId);
        await tx
          .prepare(
            "UPDATE workflow_light_stages SET current_attempt_id=NULL,conversation_id=NULL,state='pending',fanout_manifest_digest=NULL,fanout_source_attempt_id=NULL,fanout_manifest_path=NULL,fanout_limit=NULL,block_reason=NULL WHERE id=?",
          )
          .run(affected.stageId);
      }
      await tx
        .prepare("UPDATE workflow_light_stages SET revision_note=? WHERE id=?")
        .run(note, stageId);
      return reserve(tx, id, stageId);
    })();
  }
  return { previewRevision, applyRevision };
}
