import { WorkflowLightStageDefinitionSchema, type WorkflowLightDecision } from "../api-schema.js";
import { type WorkflowArtifact } from "../workflow-light-artifacts.js";
import { appendRunEvent, setTaskState } from "./store-events.js";
import type { createExecutionCoreStore } from "./store-execution-core.js";
import type { createFanoutStore } from "./store-fanout.js";
import { WorkflowLightConflict, type DB } from "./store-support.js";

export function createAttemptsStore(
  db: DB,
  executionCore: Pick<
    ReturnType<typeof createExecutionCoreStore>,
    "reserve" | "finishAttemptInTransaction" | "accept"
  >,
  fanout: Pick<ReturnType<typeof createFanoutStore>, "refreshFanout">,
) {
  const { reserve, finishAttemptInTransaction, accept } = executionCore;
  const { refreshFanout } = fanout;
  async function startRun(id: string, revision: number) {
    return db.transaction(async (tx) => {
      const r = await tx
        .prepare("SELECT id FROM workflow_light_runs WHERE id=? AND revision=? AND state='draft'")
        .get(id, revision);
      if (!r) throw new WorkflowLightConflict("Only an unchanged draft can start.");
      const first = await tx
        .prepare("SELECT id FROM workflow_light_stages WHERE run_id=? ORDER BY position LIMIT 1")
        .get(id);
      return reserve(tx, id, String(first?.id));
    })();
  }

  async function retryStage(id: string, revision: number) {
    return db.transaction(async (tx) => {
      const r = await tx
        .prepare("SELECT id FROM workflow_light_runs WHERE id=? AND revision=? AND state='blocked'")
        .get(id, revision);
      if (!r) throw new WorkflowLightConflict("Run is not retryable.");
      const stage = await tx
        .prepare(
          "SELECT s.id,a.id attempt_id,a.executor_kind,a.reason FROM workflow_light_stages s JOIN workflow_light_attempts a ON s.current_attempt_id=a.id WHERE s.run_id=? AND (s.state='rejected' OR s.state='failed') AND a.phase IN ('terminal','failed') LIMIT 1",
        )
        .get(id);
      if (!stage) throw new WorkflowLightConflict("Unknown submission cannot be retried.");
      if (stage.executor_kind === "aggregate") {
        await tx
          .prepare(
            "UPDATE workflow_light_attempts SET superseded_at=?,superseded_reason=? WHERE id=?",
          )
          .run(new Date().toISOString(), String(stage.reason ?? "Re-aggregate"), stage.attempt_id);
        await tx
          .prepare(
            "UPDATE workflow_light_stages SET current_attempt_id=NULL,state='running' WHERE id=?",
          )
          .run(stage.id);
        await tx
          .prepare("UPDATE workflow_light_runs SET state='running',revision=revision+1 WHERE id=?")
          .run(id);
        return refreshFanout(tx, id, String(stage.id));
      }
      return reserve(tx, id, String(stage.id));
    })();
  }

  async function attachReply(attemptId: string, conversationId: string, replyId: string) {
    await db.transaction(async (tx) => {
      const row = await tx
        .prepare(
          "SELECT a.stage_id,a.task_id FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id JOIN bot_messages m ON m.id=? AND m.conversation_id=a.conversation_id WHERE a.id=? AND a.conversation_id=? AND a.phase='reserved' AND a.reply_id IS NULL AND ((a.task_id IS NULL AND s.current_attempt_id=a.id) OR (t.current_attempt_id=a.id))",
        )
        .get(replyId, attemptId, conversationId);
      if (!row) throw new WorkflowLightConflict("Attempt reply binding conflict.");
      await tx
        .prepare("UPDATE workflow_light_attempts SET reply_id=? WHERE id=?")
        .run(replyId, attemptId);
      if (!row.task_id)
        await tx
          .prepare("UPDATE workflow_light_stages SET conversation_id=? WHERE id=?")
          .run(conversationId, row.stage_id);
    })();
  }

  async function markSending(attemptId: string, threadId: string) {
    await db.transaction(async (tx) => {
      const row = await tx
        .prepare(
          "UPDATE workflow_light_attempts SET phase='sent_unknown',thread_id=? WHERE id=? AND phase='reserved' AND reply_id IS NOT NULL AND (thread_id IS NULL OR thread_id=?) AND EXISTS(SELECT 1 FROM workflow_light_stages s JOIN workflow_light_runs r ON r.id=s.run_id LEFT JOIN workflow_light_task_runs t ON t.id=workflow_light_attempts.task_id WHERE s.id=workflow_light_attempts.stage_id AND r.state='running' AND ((workflow_light_attempts.task_id IS NULL AND s.current_attempt_id=workflow_light_attempts.id) OR (t.current_attempt_id=workflow_light_attempts.id AND t.stage_id=s.id))) RETURNING id,task_id",
        )
        .get(threadId, attemptId, threadId);
      if (!row)
        throw new WorkflowLightConflict("Attempt already dispatched or thread identity changed.");
      if (row.task_id) {
        const task = await tx
          .prepare(
            "UPDATE workflow_light_task_runs SET state='sent_unknown' WHERE id=? AND current_attempt_id=? AND state='reserved' RETURNING id",
          )
          .get(row.task_id, attemptId);
        if (!task) throw new WorkflowLightConflict("Task submission no longer current.");
      }
    })();
  }

  async function markStarted(attemptId: string, threadId: string, turnId: string) {
    await db.transaction(async (tx) => {
      const row = await tx
        .prepare(
          "UPDATE workflow_light_attempts SET phase='acknowledged',turn_id=? WHERE id=? AND phase='sent_unknown' AND thread_id=? RETURNING id,task_id",
        )
        .get(turnId, attemptId, threadId);
      if (!row) throw new WorkflowLightConflict("Turn receipt mismatch.");
      if (row.task_id) {
        const task = await tx
          .prepare(
            "UPDATE workflow_light_task_runs SET state='acknowledged' WHERE id=? AND current_attempt_id=? AND state='sent_unknown' RETURNING id",
          )
          .get(row.task_id, attemptId);
        if (!task) throw new WorkflowLightConflict("Task receipt no longer current.");
      }
    })();
  }

  async function finishAttempt(
    attemptId: string,
    threadId: string,
    turnId: string,
    terminalState: string,
    artifacts: WorkflowArtifact[] = [],
    artifactError?: string,
  ) {
    return db.transaction(async (tx) =>
      finishAttemptInTransaction(
        tx,
        attemptId,
        threadId,
        turnId,
        terminalState,
        artifacts,
        artifactError,
      ),
    )();
  }

  async function reconcileAttempt(
    id: string,
    revision: number,
    receipt: { id: string; threadId: string; turnId: string },
    state: string,
    text: string,
    artifacts: WorkflowArtifact[] = [],
    artifactError?: string,
  ) {
    if (!["completed", "failed", "interrupted"].includes(state))
      throw new WorkflowLightConflict("Native Turn is not terminal.");
    return db.transaction(async (tx) => {
      const a = await tx
        .prepare(
          `SELECT a.*,s.run_id,r.state run_state FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id JOIN workflow_light_runs r ON s.run_id=r.id WHERE r.id=? AND r.revision=? AND r.state IN ('blocked','cancel_requested') AND ((a.task_id IS NULL AND s.current_attempt_id=a.id AND s.state='blocked') OR (t.current_attempt_id=a.id AND t.state='blocked')) AND a.phase='blocked' AND a.id=? AND a.thread_id=? AND a.turn_id=? AND a.recovery_run_state IN ('running','pause_requested','cancel_requested')`,
        )
        .get(id, revision, receipt.id, receipt.threadId, receipt.turnId);
      if (!a) throw new WorkflowLightConflict("Recovery receipt or revision no longer matches.");
      const changed = await tx
        .prepare(
          "UPDATE bot_messages SET content=?,status=? WHERE id=? AND conversation_id=? RETURNING id",
        )
        .get(
          text,
          state === "completed" ? "completed" : state === "interrupted" ? "interrupted" : "failed",
          a.reply_id,
          a.conversation_id,
        );
      if (!changed)
        throw new WorkflowLightConflict("Original reply record missing; cannot recover.");
      await tx
        .prepare("UPDATE workflow_light_attempts SET phase='acknowledged' WHERE id=?")
        .run(receipt.id);
      await tx
        .prepare("UPDATE workflow_light_runs SET state=? WHERE id=?")
        .run(a.run_state === "cancel_requested" ? "cancel_requested" : a.recovery_run_state, id);
      if (a.task_id) await setTaskState(tx, String(a.task_id), String(a.id), "acknowledged");
      return finishAttemptInTransaction(
        tx,
        receipt.id,
        receipt.threadId,
        receipt.turnId,
        state,
        artifacts,
        artifactError,
      );
    })();
  }

  async function decide(id: string, input: WorkflowLightDecision) {
    return db.transaction(async (tx) => {
      const replay = await tx
        .prepare(
          "SELECT a.decision,a.decision_revision,a.decision_reason,a.result_digest FROM workflow_light_attempts a JOIN workflow_light_stages s ON a.stage_id=s.id WHERE a.id=? AND s.run_id=? AND a.decision IS NOT NULL",
        )
        .get(input.attemptId, id);
      if (replay) {
        if (
          replay.decision === input.decision &&
          replay.decision_revision === input.expectedRevision &&
          replay.result_digest === input.resultDigest &&
          replay.decision_reason === (input.reason ?? "")
        )
          return undefined;
        throw new WorkflowLightConflict("Review decision already recorded.");
      }
      const a = await tx
        .prepare(
          `SELECT a.*,s.run_id,s.position,s.state AS stage_state,r.state AS run_state,COALESCE(t.definition_json,s.definition_json) definition_json FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE a.id=? AND r.id=? AND r.revision=? AND ((a.task_id IS NULL AND s.current_attempt_id=a.id AND r.state IN ('waiting_review','paused') AND s.state='waiting_review') OR (t.current_attempt_id=a.id AND t.state='waiting_review' AND r.state IN ('running','waiting_review','blocked','paused','pause_requested'))) AND a.phase='terminal' AND a.decision IS NULL AND a.result_digest=?`,
        )
        .get(input.attemptId, id, input.expectedRevision, input.resultDigest);
      if (!a) throw new WorkflowLightConflict("Result or review revision is no longer current.");
      if (input.decision === "reject" && !input.reason?.trim())
        throw new WorkflowLightConflict("A rejection requires a specific reason.");
      await appendRunEvent(
        tx,
        id,
        input.expectedRevision,
        "human_decision",
        String(a.stage_id),
        input.attemptId,
        {
          decision: input.decision,
          resultDigest: input.resultDigest,
          reason: input.reason ?? "",
          actorRole: "human",
        },
      );
      await tx
        .prepare(
          "UPDATE workflow_light_attempts SET decision_revision=?,decision_reason=? WHERE id=?",
        )
        .run(input.expectedRevision, input.reason ?? "", input.attemptId);
      if (input.decision === "approve")
        return accept(
          tx,
          input.attemptId,
          String(a.stage_id),
          id,
          Number(a.position),
          ["paused", "pause_requested"].includes(String(a.run_state)),
        );
      await tx
        .prepare("UPDATE workflow_light_attempts SET decision='reject',reason=? WHERE id=?")
        .run(input.reason ?? "", input.attemptId);
      // Only an explicit rejection of a verified terminal candidate can trigger configured rework.
      // Legacy templates default to manual retry; unknown/blocked/paused work is never auto replayed.
      const def = WorkflowLightStageDefinitionSchema.parse(JSON.parse(String(a.definition_json)));
      const rejectedCount = await tx
        .prepare(
          "SELECT COUNT(*) count FROM workflow_light_attempts WHERE stage_id=? AND ((? IS NULL AND task_id IS NULL) OR task_id=?) AND decision='reject' AND decision_revision IS NOT NULL AND superseded_at IS NULL",
        )
        .get(a.stage_id, a.task_id ?? null, a.task_id ?? null);
      const autoRework =
        a.executor_kind !== "aggregate" &&
        ["running", "waiting_review"].includes(String(a.run_state)) &&
        Number(rejectedCount?.count ?? 0) <= Number(def.autoReworkLimit ?? 0) &&
        (def.autoReworkLimit ?? 0) > 0;
      if (autoRework) {
        await appendRunEvent(
          tx,
          id,
          input.expectedRevision,
          "auto_rework",
          String(a.stage_id),
          input.attemptId,
          {
            reason: input.reason,
            limit: def.autoReworkLimit,
            number: Number(rejectedCount?.count ?? 0),
          },
        );
        if (a.task_id) {
          await tx
            .prepare(
              "UPDATE workflow_light_task_runs SET state='pending',current_attempt_id=NULL WHERE id=? AND current_attempt_id=?",
            )
            .run(a.task_id, input.attemptId);
          return refreshFanout(tx, id, String(a.stage_id));
        }
        return reserve(tx, id, String(a.stage_id));
      }
      if (a.task_id) {
        await setTaskState(tx, String(a.task_id), input.attemptId, "rejected");
        return refreshFanout(tx, id, String(a.stage_id));
      }
      await tx
        .prepare("UPDATE workflow_light_stages SET state='rejected' WHERE id=?")
        .run(a.stage_id);
      await tx
        .prepare("UPDATE workflow_light_runs SET state='blocked',revision=revision+1 WHERE id=?")
        .run(id);
      return undefined;
    })();
  }

  async function settleAttempt(
    attemptId: string,
    reason = "Execution ended without verified terminal response",
  ) {
    await db.transaction(async (tx) => {
      const task = await tx
        .prepare(
          "SELECT a.phase,a.reply_id,a.task_id,s.id stage_id,r.id run_id,r.state run_state FROM workflow_light_attempts a JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.current_attempt_id=a.id JOIN workflow_light_stages s ON s.id=t.stage_id JOIN workflow_light_runs r ON r.id=s.run_id WHERE a.id=? AND a.phase IN ('reserved','sent_unknown','acknowledged')",
        )
        .get(attemptId);
      if (task) {
        const unsent = task.phase === "reserved";
        const controlState = String(task.run_state);
        const next = unsent ? "failed" : "blocked";
        if (
          unsent &&
          ["paused", "pause_requested", "cancel_requested", "cancelled"].includes(controlState)
        ) {
          await tx
            .prepare("UPDATE workflow_light_attempts SET phase='failed',reason=? WHERE id=?")
            .run(reason, attemptId);
          if (task.reply_id)
            await tx
              .prepare(
                "UPDATE bot_messages SET status='failed',content=? WHERE id=? AND status='running'",
              )
              .run(reason, task.reply_id);
          const newState =
            controlState === "cancel_requested" || controlState === "cancelled"
              ? "cancelled"
              : "pending";
          await tx
            .prepare(
              "UPDATE workflow_light_task_runs SET state=?,current_attempt_id=NULL WHERE id=? AND current_attempt_id=?",
            )
            .run(newState, task.task_id, attemptId);
          await refreshFanout(tx, String(task.run_id), String(task.stage_id));
          return;
        }
        if (unsent && task.reply_id)
          await tx
            .prepare(
              "UPDATE bot_messages SET status='failed',content=? WHERE id=? AND status='running'",
            )
            .run(reason, task.reply_id);
        await tx
          .prepare(
            "UPDATE workflow_light_attempts SET phase=?,reason=?,recovery_run_state=? WHERE id=?",
          )
          .run(next, reason, task.run_state === "blocked" ? "running" : task.run_state, attemptId);
        await tx
          .prepare(
            "UPDATE workflow_light_task_runs SET state=? WHERE id=? AND current_attempt_id=?",
          )
          .run(next, task.task_id, attemptId);
        await tx
          .prepare("UPDATE workflow_light_stages SET state='blocked' WHERE id=?")
          .run(task.stage_id);
        await tx
          .prepare(
            "UPDATE workflow_light_runs SET state=CASE WHEN state='cancel_requested' THEN state ELSE 'blocked' END,revision=revision+1 WHERE id=?",
          )
          .run(task.run_id);
        return;
      }
      const a = await tx
        .prepare(
          "SELECT a.phase,a.stage_id,s.run_id,a.reply_id,r.state AS run_state FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.current_attempt_id=a.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE a.id=? AND a.phase IN ('reserved','sent_unknown','acknowledged')",
        )
        .get(attemptId);
      if (!a) return;
      const knownUnsent = a.phase === "reserved";
      if (knownUnsent && a.reply_id)
        await tx
          .prepare(
            "UPDATE bot_messages SET status='failed',content=? WHERE id=? AND status='running'",
          )
          .run(reason, a.reply_id);

      await tx
        .prepare(
          "UPDATE workflow_light_attempts SET phase=?,reason=?,recovery_run_state=? WHERE id=?",
        )
        .run(knownUnsent ? "failed" : "blocked", reason, a.run_state, attemptId);
      if (knownUnsent && ["paused", "pause_requested"].includes(String(a.run_state))) {
        await tx
          .prepare(
            "UPDATE workflow_light_stages SET state='pending',current_attempt_id=NULL,conversation_id=NULL WHERE id=? AND current_attempt_id=?",
          )
          .run(a.stage_id, attemptId);
        await tx
          .prepare("UPDATE workflow_light_runs SET state='paused',revision=revision+1 WHERE id=?")
          .run(a.run_id);
        return;
      }
      await tx
        .prepare("UPDATE workflow_light_stages SET state=? WHERE id=?")
        .run(knownUnsent ? "failed" : "blocked", a.stage_id);
      await tx
        .prepare(
          "UPDATE workflow_light_runs SET state=CASE WHEN state='cancel_requested' THEN state ELSE 'blocked' END,revision=revision+1 WHERE id=?",
        )
        .run(a.run_id);
    })();
  }
  return {
    startRun,
    retryStage,
    attachReply,
    markSending,
    markStarted,
    finishAttempt,
    reconcileAttempt,
    decide,
    settleAttempt,
  };
}
