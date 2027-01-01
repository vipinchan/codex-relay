import { WorkflowLightStageDefinitionSchema } from "../api-schema.js";
import { appendRunEvent } from "./store-events.js";
import type { createExecutionCoreStore } from "./store-execution-core.js";
import type { createFanoutStore } from "./store-fanout.js";
import type { createQueriesStore } from "./store-queries.js";
import { reserveReview } from "./store-review-reservation.js";
import { WorkflowLightConflict, type DB, type Reservation } from "./store-support.js";

export function createRunControlsStore(
  db: DB,
  fanout: Pick<ReturnType<typeof createFanoutStore>, "refreshFanout">,
  executionCore: Pick<ReturnType<typeof createExecutionCoreStore>, "reserve" | "accept">,
  queries: Pick<ReturnType<typeof createQueriesStore>, "getRun">,
) {
  const { refreshFanout } = fanout;
  const { reserve, accept } = executionCore;
  const { getRun } = queries;
  async function pauseRun(id: string, revision: number) {
    await db.transaction(async (tx) => {
      const run = await tx
        .prepare("SELECT state FROM workflow_light_runs WHERE id=? AND revision=?")
        .get(id, revision);
      if (
        !run ||
        !["running", "waiting_review", "waiting_collaboration"].includes(String(run.state))
      )
        throw new WorkflowLightConflict("Run cannot be paused at its current revision.");
      await tx
        .prepare("UPDATE workflow_light_runs SET state=?,revision=revision+1 WHERE id=?")
        .run(run.state === "running" ? "pause_requested" : "paused", id);
    })();
  }

  async function resumeRun(id: string, revision: number) {
    return db.transaction(async (tx) => {
      const run = await tx
        .prepare("SELECT state FROM workflow_light_runs WHERE id=? AND revision=?")
        .get(id, revision);
      if (!run || !["pause_requested", "paused"].includes(String(run.state)))
        throw new WorkflowLightConflict("Run is not paused at its current revision.");
      const collaboration = await tx
        .prepare(
          "SELECT a.id FROM workflow_light_stages s JOIN workflow_light_attempts a ON a.conversation_id=s.conversation_id WHERE s.run_id=? AND s.state='waiting_collaboration' AND a.phase='waiting_collaboration'",
        )
        .get(id);
      if (collaboration) {
        await tx
          .prepare(
            "UPDATE workflow_light_runs SET state='waiting_collaboration',revision=revision+1 WHERE id=?",
          )
          .run(id);
        return;
      }
      const deferred = await tx
        .prepare(`
        SELECT a.id,s.id stage_id,a.task_id FROM workflow_light_attempts a
        JOIN workflow_light_stages s ON s.id=a.stage_id
        LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id
        WHERE s.run_id=? AND a.phase='terminal' AND a.decision IS NULL AND a.result_digest IS NOT NULL
          AND ((a.task_id IS NULL AND s.current_attempt_id=a.id AND s.state='reviewing') OR
          (t.current_attempt_id=a.id AND t.state='reviewing' AND t.superseded_at IS NULL))
          AND NOT EXISTS(SELECT 1 FROM workflow_light_reviews v WHERE v.attempt_id=a.id)
      `)
        .all(id);
      if (deferred.length) {
        await tx
          .prepare("UPDATE workflow_light_runs SET state='running',revision=revision+1 WHERE id=?")
          .run(id);
        const batch: Reservation[] = [];
        for (const d of deferred)
          batch.push(await reserveReview(tx, String(d.id), String(d.stage_id), id, "running"));
        return { ...batch[0]!, siblings: batch.slice(1) };
      }
      const activeFanout = await tx
        .prepare(
          "SELECT id,current_attempt_id FROM workflow_light_stages WHERE run_id=? AND fanout_manifest_digest IS NOT NULL AND state NOT IN ('accepted','cancelled','pending')",
        )
        .get(id);
      if (activeFanout && !activeFanout.current_attempt_id) {
        await tx
          .prepare("UPDATE workflow_light_runs SET state='running',revision=revision+1 WHERE id=?")
          .run(id);
        return refreshFanout(tx, id, String(activeFanout.id));
      }
      if (run.state === "pause_requested") {
        await tx
          .prepare("UPDATE workflow_light_runs SET state='running',revision=revision+1 WHERE id=?")
          .run(id);
        return;
      }
      const stage = await tx
        .prepare(
          "SELECT s.*,a.id AS attempt_id FROM workflow_light_stages s JOIN workflow_light_attempts a ON s.current_attempt_id=a.id WHERE s.run_id=? AND s.state='waiting_review' AND a.phase='terminal' AND a.decision IS NULL",
        )
        .get(id);
      if (!stage) {
        // An explicitly approved result while paused may leave the next stage pending.
        // Only resume itself can reserve it; earlier stages must all be accepted.
        const next = await tx
          .prepare(
            "SELECT s.id FROM workflow_light_stages s WHERE s.run_id=? AND s.state='pending' AND NOT EXISTS(SELECT 1 FROM workflow_light_stages p WHERE p.run_id=s.run_id AND p.position<s.position AND p.state<>'accepted') ORDER BY s.position LIMIT 1",
          )
          .get(id);
        if (next) return reserve(tx, id, String(next.id));
        throw new WorkflowLightConflict("Paused result requires reconciliation.");
      }
      const def = WorkflowLightStageDefinitionSchema.parse(
        JSON.parse(String(stage.definition_json)),
      );
      if (!def.requireApproval && !stage.fanout_manifest_digest)
        return accept(tx, String(stage.attempt_id), String(stage.id), id, Number(stage.position));
      await tx
        .prepare(
          "UPDATE workflow_light_runs SET state='waiting_review',revision=revision+1 WHERE id=?",
        )
        .run(id);
    })();
  }

  async function cancelRun(id: string, revision: number, canInterrupt = true) {
    return db.transaction(async (tx) => {
      const run = await tx
        .prepare("SELECT state FROM workflow_light_runs WHERE id=? AND revision=?")
        .get(id, revision);
      if (!run) throw new WorkflowLightConflict("Run revision changed.");
      const fanout = await tx
        .prepare(
          "SELECT id FROM workflow_light_stages WHERE run_id=? AND fanout_manifest_digest IS NOT NULL AND state NOT IN ('accepted','cancelled','pending') LIMIT 1",
        )
        .get(id);
      if (fanout) {
        const rows = await tx
          .prepare(
            "SELECT t.id task_id,t.state,a.id attempt_id,a.phase,a.thread_id,a.turn_id,a.reply_id,v.id review_id,v.phase review_phase,v.thread_id review_thread,v.turn_id review_turn FROM workflow_light_task_runs t LEFT JOIN workflow_light_attempts a ON a.id=t.current_attempt_id LEFT JOIN workflow_light_reviews v ON v.attempt_id=a.id WHERE t.stage_id=? AND t.superseded_at IS NULL",
          )
          .all(fanout.id);
        const receipts: { attemptId: string; threadId: string; turnId: string }[] = [];
        let outstanding = false;
        for (const row of rows) {
          if (["accepted", "cancelled"].includes(String(row.state))) continue;
          const reviewActive = ["reserved", "sent_unknown", "acknowledged", "blocked"].includes(
            String(row.review_phase),
          );
          const phase = reviewActive ? String(row.review_phase) : String(row.phase);
          const nativeId = reviewActive ? row.review_id : row.attempt_id;
          const thread = reviewActive ? row.review_thread : row.thread_id;
          const turn = reviewActive ? row.review_turn : row.turn_id;
          if (["sent_unknown", "acknowledged", "blocked"].includes(phase)) {
            outstanding = true;
            if (thread && turn && canInterrupt)
              receipts.push({
                attemptId: String(nativeId),
                threadId: String(thread),
                turnId: String(turn),
              });
            if (phase === "acknowledged")
              await tx
                .prepare("UPDATE workflow_light_task_runs SET state='cancel_requested' WHERE id=?")
                .run(row.task_id);
            continue;
          }
          if (phase === "reserved") {
            if (reviewActive)
              await tx
                .prepare(
                  "UPDATE workflow_light_reviews SET phase='terminal',reason='Cancelled before submission' WHERE id=?",
                )
                .run(nativeId);
            else
              await tx
                .prepare(
                  "UPDATE workflow_light_attempts SET phase='failed',reason='Cancelled before submission' WHERE id=?",
                )
                .run(nativeId);
          }
          await tx
            .prepare("UPDATE workflow_light_task_runs SET state='cancelled' WHERE id=?")
            .run(row.task_id);
        }
        await tx
          .prepare("UPDATE workflow_light_runs SET state=?,revision=revision+1 WHERE id=?")
          .run(outstanding ? "cancel_requested" : "cancelled", id);
        if (!outstanding)
          await tx
            .prepare("UPDATE workflow_light_stages SET state='cancelled' WHERE id=?")
            .run(fanout.id);
        return { kind: "fanout" as const, receipts };
      }
      if (
        [
          "draft",
          "waiting_manual",
          "waiting_script",
          "waiting_review",
          "waiting_collaboration",
          "paused",
        ].includes(String(run.state))
      ) {
        await tx
          .prepare(
            "UPDATE workflow_light_stages SET state='cancelled' WHERE run_id=? AND state IN ('waiting_review','waiting_manual','waiting_script','waiting_collaboration')",
          )
          .run(id);
        await tx
          .prepare(
            "UPDATE workflow_light_runs SET state='cancelled',revision=revision+1 WHERE id=?",
          )
          .run(id);
        return;
      }
      if (!["running", "pause_requested"].includes(String(run.state)) || !canInterrupt)
        throw new WorkflowLightConflict("Run cannot safely be cancelled now.");
      const script = await tx
        .prepare(
          "SELECT a.id,a.process_id FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.current_attempt_id=a.id WHERE s.run_id=? AND a.executor_kind='script' AND a.phase='sent_unknown' AND a.process_id IS NOT NULL",
        )
        .get(id);
      if (script) {
        await tx
          .prepare(
            "UPDATE workflow_light_runs SET state='cancel_requested',revision=revision+1 WHERE id=?",
          )
          .run(id);
        return {
          kind: "script" as const,
          attemptId: String(script.id),
          processId: String(script.process_id),
        };
      }
      const producer = await tx
        .prepare(
          "SELECT a.thread_id,a.turn_id,a.id FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.current_attempt_id=a.id WHERE s.run_id=? AND s.state='running' AND a.phase='acknowledged' AND a.thread_id IS NOT NULL AND a.turn_id IS NOT NULL",
        )
        .get(id);
      const reviewer = await tx
        .prepare(
          "SELECT v.id,v.thread_id,v.turn_id FROM workflow_light_reviews v JOIN workflow_light_attempts a ON a.id=v.attempt_id JOIN workflow_light_stages s ON s.current_attempt_id=a.id WHERE s.run_id=? AND s.state='reviewing' AND v.phase='acknowledged' AND v.thread_id IS NOT NULL AND v.turn_id IS NOT NULL",
        )
        .get(id);
      const a = producer ?? reviewer;
      if (!a)
        throw new WorkflowLightConflict(
          "Wait for native Turn acknowledgement before requesting cancellation.",
        );
      await tx
        .prepare(
          "UPDATE workflow_light_runs SET state='cancel_requested',revision=revision+1 WHERE id=?",
        )
        .run(id);
      return {
        kind: "turn" as const,
        attemptId: String(a.id),
        threadId: String(a.thread_id),
        turnId: String(a.turn_id),
      };
    })();
  }

  async function cancelDraft(id: string, revision: number) {
    await db.transaction(async (tx) => {
      const r = await tx
        .prepare(
          "UPDATE workflow_light_runs SET state='cancelled',revision=revision+1 WHERE id=? AND revision=? AND state='draft' RETURNING id",
        )
        .get(id, revision);
      if (!r)
        throw new WorkflowLightConflict("Only unchanged unstarted runs can be cancelled here.");
    })();
    return (await getRun(id))!;
  }

  async function updateRunMetadata(
    id: string,
    expectedRevision: number,
    name: string,
    description: string,
  ) {
    await db.transaction(async (tx) => {
      const row = await tx
        .prepare(
          "UPDATE workflow_light_runs SET name=?,description=?,revision=revision+1 WHERE id=? AND revision=? AND archived_at IS NULL RETURNING id",
        )
        .get(name, description, id, expectedRevision);
      if (!row) throw new WorkflowLightConflict("Instance revision changed or already archived.");
      await appendRunEvent(tx, id, expectedRevision + 1, "metadata_updated", null, null, {
        name,
        description,
      });
    })();
    return (await getRun(id))!;
  }

  async function setRunArchived(id: string, expectedRevision: number, archive: boolean) {
    await db.transaction(async (tx) => {
      const row = await tx
        .prepare(
          "UPDATE workflow_light_runs SET archived_at=?,revision=revision+1 WHERE id=? AND revision=? AND state IN ('completed','cancelled') AND ((?=1 AND archived_at IS NULL) OR (?=0 AND archived_at IS NOT NULL)) RETURNING id",
        )
        .get(
          archive ? new Date().toISOString() : null,
          id,
          expectedRevision,
          Number(archive),
          Number(archive),
        );
      if (!row)
        throw new WorkflowLightConflict(
          "Only an unchanged terminal instance can be archived or restored.",
        );
      await appendRunEvent(
        tx,
        id,
        expectedRevision + 1,
        archive ? "archived" : "restored",
        null,
        null,
        {},
      );
    })();
    return (await getRun(id))!;
  }

  async function claimWorkflowNotification(id: string) {
    // Claim exactly one notification per business-state revision. No resend on unknown delivery.
    const row = await db
      .prepare(
        "UPDATE workflow_light_runs SET last_notified_revision=revision WHERE id=? AND last_notified_revision<revision AND (state IN ('waiting_review','waiting_manual','waiting_script','waiting_collaboration','blocked','completed') OR (state IN ('running','paused','pause_requested') AND (EXISTS(SELECT 1 FROM workflow_light_task_runs t JOIN workflow_light_stages s ON s.id=t.stage_id WHERE s.run_id=workflow_light_runs.id AND t.superseded_at IS NULL AND t.state='waiting_review') OR EXISTS(SELECT 1 FROM workflow_light_stages s JOIN workflow_light_attempts a ON a.id=s.current_attempt_id WHERE s.run_id=workflow_light_runs.id AND s.state='waiting_review' AND a.phase='terminal' AND a.decision IS NULL)))) RETURNING CASE WHEN state IN ('running','paused','pause_requested') THEN 'waiting_review' ELSE state END AS state",
      )
      .get(id);
    const state = row?.state;
    if (
      state === "waiting_review" ||
      state === "waiting_manual" ||
      state === "waiting_collaboration" ||
      state === "waiting_script" ||
      state === "blocked" ||
      state === "completed"
    )
      return state;
    return undefined;
  }
  return {
    pauseRun,
    resumeRun,
    cancelRun,
    cancelDraft,
    updateRunMetadata,
    setRunArchived,
    claimWorkflowNotification,
  };
}
