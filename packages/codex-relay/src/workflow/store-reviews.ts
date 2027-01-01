import {
  WorkflowLightStageDefinitionSchema,
  WorkflowReviewerVerdictSchema,
} from "../api-schema.js";
import { setTaskState } from "./store-events.js";
import type { createExecutionCoreStore } from "./store-execution-core.js";
import type { createFanoutStore } from "./store-fanout.js";
import { WorkflowLightConflict, type DB, type Tx } from "./store-support.js";

export function createReviewsStore(
  db: DB,
  fanout: Pick<ReturnType<typeof createFanoutStore>, "refreshFanout">,
  executionCore: Pick<ReturnType<typeof createExecutionCoreStore>, "accept">,
) {
  const { refreshFanout } = fanout;
  const { accept } = executionCore;
  async function attachReviewReply(id: string, conversationId: string, replyId: string) {
    const changed = await db
      .prepare(
        "UPDATE workflow_light_reviews SET reply_id=? WHERE id=? AND conversation_id=? AND phase='reserved' AND reply_id IS NULL AND EXISTS(SELECT 1 FROM bot_messages WHERE id=? AND conversation_id=?) RETURNING id",
      )
      .get(replyId, id, conversationId, replyId, conversationId);
    if (!changed) throw new WorkflowLightConflict("Reviewer reply binding conflict.");
  }

  async function markReviewSending(id: string, threadId: string) {
    const changed = await db
      .prepare(
        "UPDATE workflow_light_reviews SET phase='sent_unknown',thread_id=? WHERE id=? AND phase='reserved' AND reply_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.id=a.stage_id JOIN workflow_light_runs r ON r.id=s.run_id WHERE a.id=workflow_light_reviews.attempt_id AND a.task_id IS NOT NULL AND r.state IN ('cancel_requested','cancelled')) RETURNING id",
      )
      .get(threadId, id);
    if (!changed) throw new WorkflowLightConflict("Reviewer already dispatched.");
  }

  async function markReviewStarted(id: string, threadId: string, turnId: string) {
    const changed = await db
      .prepare(
        "UPDATE workflow_light_reviews SET phase='acknowledged',turn_id=? WHERE id=? AND phase='sent_unknown' AND thread_id=? RETURNING id",
      )
      .get(turnId, id, threadId);
    if (!changed) throw new WorkflowLightConflict("Reviewer receipt mismatch.");
  }

  async function finishReviewInTransaction(
    tx: Tx,
    id: string,
    threadId: string,
    turnId: string,
    state: string,
  ) {
    const row = await tx
      .prepare(
        "SELECT v.*,a.result_digest,a.stage_id,a.task_id,s.run_id,s.position,COALESCE(t.definition_json,s.definition_json) definition_json,r.state run_state FROM workflow_light_reviews v JOIN workflow_light_attempts a ON a.id=v.attempt_id JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE v.id=? AND v.phase='acknowledged' AND v.thread_id=? AND v.turn_id=? AND ((a.task_id IS NULL AND s.current_attempt_id=a.id) OR t.current_attempt_id=a.id)",
      )
      .get(id, threadId, turnId);
    if (!row) return;
    const reply = await tx
      .prepare("SELECT content,status FROM bot_messages WHERE id=? AND conversation_id=?")
      .get(row.reply_id, row.conversation_id);
    let verdict: ReturnType<typeof WorkflowReviewerVerdictSchema.safeParse> | undefined;
    const text = String(reply?.content ?? "").slice(0, 20000);
    try {
      if (state === "completed" && reply?.status === "completed")
        verdict = WorkflowReviewerVerdictSchema.safeParse(JSON.parse(text));
    } catch {
      /* malformed reviewer verdict */
    }
    const verified =
      verdict?.success &&
      verdict.data.artifactDigest === row.target_digest &&
      row.target_digest === row.result_digest
        ? verdict.data
        : undefined;
    const decision = verified?.decision ?? null;
    const reason =
      verified?.reason ?? "Reviewer verdict missing, invalid, or not bound to candidate digest.";
    await tx
      .prepare(
        "UPDATE workflow_light_reviews SET phase='terminal',text=?,decision=?,reason=? WHERE id=?",
      )
      .run(text, decision, reason, id);
    if (row.run_state === "cancel_requested") {
      if (row.task_id) {
        await setTaskState(tx, String(row.task_id), String(row.attempt_id), "cancelled");
        return refreshFanout(tx, String(row.run_id), String(row.stage_id));
      }
      await tx
        .prepare("UPDATE workflow_light_stages SET state='cancelled' WHERE id=?")
        .run(row.stage_id);
      await tx
        .prepare("UPDATE workflow_light_runs SET state='cancelled',revision=revision+1 WHERE id=?")
        .run(row.run_id);
      return;
    }
    if (decision !== "pass") {
      await tx
        .prepare("UPDATE workflow_light_attempts SET decision='reject',reason=? WHERE id=?")
        .run(reason, row.attempt_id);
      if (row.task_id) {
        await setTaskState(tx, String(row.task_id), String(row.attempt_id), "rejected");
        return refreshFanout(tx, String(row.run_id), String(row.stage_id));
      }
      await tx
        .prepare("UPDATE workflow_light_stages SET state='rejected' WHERE id=?")
        .run(row.stage_id);
      await tx
        .prepare("UPDATE workflow_light_runs SET state='blocked',revision=revision+1 WHERE id=?")
        .run(row.run_id);
      return;
    }
    const def = WorkflowLightStageDefinitionSchema.parse(JSON.parse(String(row.definition_json)));
    if (row.task_id) {
      if (!def.requireApproval)
        return accept(
          tx,
          String(row.attempt_id),
          String(row.stage_id),
          String(row.run_id),
          Number(row.position),
        );
      await setTaskState(tx, String(row.task_id), String(row.attempt_id), "waiting_review");
      return refreshFanout(tx, String(row.run_id), String(row.stage_id));
    }
    if (!def.requireApproval && row.run_state !== "pause_requested")
      return accept(
        tx,
        String(row.attempt_id),
        String(row.stage_id),
        String(row.run_id),
        Number(row.position),
      );
    await tx
      .prepare("UPDATE workflow_light_stages SET state='waiting_review' WHERE id=?")
      .run(row.stage_id);
    await tx
      .prepare("UPDATE workflow_light_runs SET state=?,revision=revision+1 WHERE id=?")
      .run(row.run_state === "pause_requested" ? "paused" : "waiting_review", row.run_id);
  }

  async function finishReview(id: string, threadId: string, turnId: string, state: string) {
    return db.transaction(async (tx) =>
      finishReviewInTransaction(tx, id, threadId, turnId, state),
    )();
  }

  async function settleReview(
    id: string,
    reason = "Reviewer execution ended without verified terminal response",
  ) {
    await db.transaction(async (tx) => {
      const row = await tx
        .prepare(
          "SELECT v.phase,v.attempt_id,a.task_id,s.id stage_id,s.run_id,r.state run_state FROM workflow_light_reviews v JOIN workflow_light_attempts a ON a.id=v.attempt_id JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE v.id=? AND v.phase IN ('reserved','sent_unknown','acknowledged') AND ((a.task_id IS NULL AND s.current_attempt_id=a.id) OR t.current_attempt_id=a.id)",
        )
        .get(id);
      if (!row) return;
      await tx
        .prepare(
          "UPDATE workflow_light_reviews SET phase='blocked',reason=?,recovery_run_state=? WHERE id=?",
        )
        .run(reason, row.run_state, id);
      if (row.task_id)
        await setTaskState(tx, String(row.task_id), String(row.attempt_id), "blocked");
      await tx
        .prepare("UPDATE workflow_light_stages SET state='blocked' WHERE id=?")
        .run(row.stage_id);
      await tx
        .prepare(
          "UPDATE workflow_light_runs SET state=CASE WHEN state='cancel_requested' THEN state ELSE 'blocked' END,revision=revision+1 WHERE id=?",
        )
        .run(row.run_id);
    })();
  }

  async function reconcileReview(
    id: string,
    revision: number,
    receipt: { id: string; threadId: string; turnId: string },
    state: string,
    text: string,
  ) {
    if (!["completed", "failed", "interrupted"].includes(state))
      throw new WorkflowLightConflict("Native Reviewer Turn is not terminal.");
    return db.transaction(async (tx) => {
      const v = await tx
        .prepare(
          "SELECT v.*,a.task_id,r.state run_state FROM workflow_light_reviews v JOIN workflow_light_attempts a ON a.id=v.attempt_id JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE r.id=? AND r.revision=? AND r.state IN ('blocked','cancel_requested') AND ((a.task_id IS NULL AND s.current_attempt_id=a.id AND s.state='blocked') OR (t.current_attempt_id=a.id AND t.state='blocked')) AND v.phase='blocked' AND v.id=? AND v.thread_id=? AND v.turn_id=? AND v.recovery_run_state IN ('running','pause_requested','cancel_requested')",
        )
        .get(id, revision, receipt.id, receipt.threadId, receipt.turnId);
      if (!v)
        throw new WorkflowLightConflict("Reviewer recovery receipt or revision no longer matches.");
      const changed = await tx
        .prepare(
          "UPDATE bot_messages SET content=?,status=? WHERE id=? AND conversation_id=? RETURNING id",
        )
        .get(
          text,
          state === "completed" ? "completed" : state === "interrupted" ? "interrupted" : "failed",
          v.reply_id,
          v.conversation_id,
        );
      if (!changed) throw new WorkflowLightConflict("Original Reviewer reply record missing.");
      await tx
        .prepare("UPDATE workflow_light_reviews SET phase='acknowledged' WHERE id=?")
        .run(receipt.id);
      await tx
        .prepare("UPDATE workflow_light_runs SET state=? WHERE id=?")
        .run(v.run_state === "cancel_requested" ? "cancel_requested" : v.recovery_run_state, id);
      if (v.task_id) await setTaskState(tx, String(v.task_id), String(v.attempt_id), "reviewing");
      return finishReviewInTransaction(tx, receipt.id, receipt.threadId, receipt.turnId, state);
    })();
  }
  return {
    attachReviewReply,
    markReviewSending,
    markReviewStarted,
    finishReview,
    settleReview,
    reconcileReview,
  };
}
