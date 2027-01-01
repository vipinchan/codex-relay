import {
  BotSchema,
  WorkflowArtifactSchema,
  WorkflowLightRunSchema,
  WorkflowLightStageDefinitionSchema,
  WorkflowLightTaskRunSchema,
  WorkflowMachineEvidenceSchema,
  WorkflowReviewerEvidenceSchema,
  WorkflowRunEventSchema,
} from "../api-schema.js";
import { verifyWorkflowArtifacts } from "../workflow-light-artifacts.js";
import { openClarifications } from "./store-clarification.js";
import { WorkflowLightConflict, verifyWorkflowWorkspace, type DB } from "./store-support.js";

export function createQueriesStore(db: DB) {
  async function getReview(attemptId: string) {
    const v = await db
      .prepare("SELECT * FROM workflow_light_reviews WHERE attempt_id=?")
      .get(attemptId);
    return v
      ? WorkflowReviewerEvidenceSchema.parse({
          id: v.id,
          botId: v.bot_id,
          conversationId: v.conversation_id,
          threadId: v.thread_id,
          turnId: v.turn_id,
          phase: v.phase,
          targetDigest: v.target_digest,
          decision: v.decision,
          reason: v.reason,
          text: v.text,
        })
      : null;
  }

  async function listAttempts(stageId: string) {
    const stage = await db.prepare("SELECT id FROM workflow_light_stages WHERE id=?").get(stageId);
    if (!stage) return undefined;
    const rows = await db
      .prepare(
        "SELECT a.*,t.task_key FROM workflow_light_attempts a LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id WHERE a.stage_id=? ORDER BY a.ordinal",
      )
      .all(stageId);
    return Promise.all(
      rows.map(async (a) => ({
        id: a.id,
        ordinal: a.ordinal,
        conversationId: a.conversation_id ?? a.history_conversation_id,
        taskId: a.task_id,
        taskKey: a.task_key,
        executorKind: a.executor_kind,
        processId: a.process_id,
        exitCode: a.exit_code,
        stderr: a.stderr,
        scriptContractId: a.script_contract_id,
        phase: a.phase,
        replyId: a.reply_id,
        threadId: a.thread_id,
        turnId: a.turn_id,
        resultText: a.result_text,
        resultDigest: a.result_digest,
        decision: a.decision,
        reason: a.reason,
        review: await getReview(String(a.id)),
        supersededAt: a.superseded_at,
        supersededReason: a.superseded_reason,
        machineEvidence: a.machine_evidence_json
          ? WorkflowMachineEvidenceSchema.parse(JSON.parse(String(a.machine_evidence_json)))
          : null,
        artifacts: WorkflowArtifactSchema.array().parse(
          JSON.parse(String(a.artifacts_json ?? "[]")),
        ),
      })),
    );
  }

  async function getMaterial(runId: string, index: number) {
    if (!Number.isInteger(index) || index < 0) return undefined;
    const run = await db
      .prepare(
        "SELECT material_refs_json,workspace_path,workspace_identity FROM workflow_light_runs WHERE id=?",
      )
      .get(runId);
    if (!run) return undefined;
    await verifyWorkflowWorkspace(
      String(run.workspace_path),
      typeof run.workspace_identity === "string" ? run.workspace_identity : null,
    );
    const artifact = WorkflowArtifactSchema.array().parse(
      JSON.parse(String(run.material_refs_json ?? "[]")),
    )[index];
    if (!artifact) return undefined;
    await verifyWorkflowArtifacts([artifact]).catch(() => {
      throw new WorkflowLightConflict("Registered input material changed.");
    });
    return artifact;
  }

  async function getArtifact(attemptId: string, index: number) {
    const a = await db
      .prepare("SELECT artifacts_json FROM workflow_light_attempts WHERE id=? AND phase='terminal'")
      .get(attemptId);
    const artifacts = WorkflowArtifactSchema.array().parse(
      JSON.parse(String(a?.artifacts_json ?? "[]")),
    );
    const artifact = artifacts[index];
    if (!artifact) return undefined;
    await verifyWorkflowArtifacts([artifact]).catch(() => {
      throw new WorkflowLightConflict("Artifact snapshot changed.");
    });
    return artifact;
  }

  async function isWorkflowConversation(id: string) {
    return Boolean(
      await db
        .prepare(
          "SELECT id FROM workflow_light_attempts WHERE conversation_id=? UNION ALL SELECT id FROM workflow_light_reviews WHERE conversation_id=?",
        )
        .get(id, id),
    );
  }

  async function isWorkflowThread(threadId: string) {
    return Boolean(
      await db
        .prepare(`
        SELECT 1 AS owned FROM workflow_light_attempts WHERE thread_id=?
        UNION ALL SELECT 1 FROM workflow_light_reviews WHERE thread_id=?
        UNION ALL SELECT 1 FROM bot_threads t
          JOIN bot_conversations c ON c.id=t.conversation_id
          WHERE t.thread_id=? AND (
            c.kind='group' OR
            EXISTS(SELECT 1 FROM workflow_light_attempts a WHERE a.conversation_id=c.id) OR
            EXISTS(SELECT 1 FROM workflow_light_reviews v WHERE v.conversation_id=c.id)
          )
        UNION ALL SELECT 1 FROM bot_messages m
          JOIN bot_conversations c ON c.id=m.conversation_id
          WHERE c.kind='group' AND m.runtime_json IS NOT NULL
            AND json_extract(m.runtime_json,'$.threadId')=?
        LIMIT 1
      `)
        .get(threadId, threadId, threadId, threadId),
    );
  }

  async function reconciliationReceipt(id: string, revision: number, taskId?: string) {
    const a = await db
      .prepare(
        `SELECT a.id,a.thread_id,a.turn_id,COALESCE(t.definition_json,s.definition_json) definition_json,r.workspace_path,c.workspace_path AS source_path FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id JOIN workflow_light_runs r ON s.run_id=r.id JOIN bot_conversations c ON c.id=a.conversation_id WHERE r.id=? AND r.revision=? AND r.state IN ('blocked','cancel_requested') AND ((a.task_id IS NULL AND s.current_attempt_id=a.id AND s.state='blocked' AND ? IS NULL) OR (t.current_attempt_id=a.id AND t.state='blocked' AND t.id=?)) AND a.phase='blocked' AND a.thread_id IS NOT NULL AND a.turn_id IS NOT NULL AND a.recovery_run_state IN ('running','pause_requested','cancel_requested')`,
      )
      .get(id, revision, taskId ?? null, taskId ?? null);
    if (!a) {
      const v = await db
        .prepare(
          "SELECT v.id,v.thread_id,v.turn_id FROM workflow_light_reviews v JOIN workflow_light_attempts a ON a.id=v.attempt_id JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE r.id=? AND r.revision=? AND r.state IN ('blocked','cancel_requested') AND ((a.task_id IS NULL AND s.current_attempt_id=a.id AND s.state='blocked' AND ? IS NULL) OR (t.current_attempt_id=a.id AND t.state='blocked' AND t.id=?)) AND v.phase='blocked' AND v.thread_id IS NOT NULL AND v.turn_id IS NOT NULL AND v.recovery_run_state IN ('running','pause_requested','cancel_requested')",
        )
        .get(id, revision, taskId ?? null, taskId ?? null);
      if (!v)
        throw new WorkflowLightConflict(
          "No exact native Turn receipt is available; do not replay.",
        );
      return {
        kind: "reviewer" as const,
        id: String(v.id),
        threadId: String(v.thread_id),
        turnId: String(v.turn_id),
      };
    }
    return {
      kind: "producer" as const,
      id: String(a.id),
      threadId: String(a.thread_id),
      turnId: String(a.turn_id),
      workspacePath: String(a.workspace_path),
      sourcePath: String(a.source_path),
      outputFiles:
        WorkflowLightStageDefinitionSchema.parse(JSON.parse(String(a.definition_json)))
          .outputFiles ?? [],
    };
  }

  async function getFanoutTaskRuns(stageId: string) {
    const rows = await db
      .prepare(
        "SELECT t.id slot_id,t.task_key,t.position,t.definition_json,t.state slot_state,a.* FROM workflow_light_task_runs t LEFT JOIN workflow_light_attempts a ON a.id=t.current_attempt_id WHERE t.stage_id=? AND t.superseded_at IS NULL ORDER BY t.position",
      )
      .all(stageId);
    return Promise.all(
      rows.map(async (row) =>
        WorkflowLightTaskRunSchema.parse({
          id: row.slot_id,
          key: row.task_key,
          name: JSON.parse(String(row.definition_json)).name,
          position: row.position,
          state: row.slot_state,
          conversationId: row.conversation_id ?? null,
          attempt: row.id
            ? {
                id: row.id,
                ordinal: row.ordinal,
                phase: row.phase,
                executorKind: row.executor_kind,
                processId: row.process_id,
                exitCode: row.exit_code,
                stderr: row.stderr,
                threadId: row.thread_id,
                turnId: row.turn_id,
                replyId: row.reply_id,
                resultText: row.result_text,
                resultDigest: row.result_digest,
                decision: row.decision,
                reason: row.reason,
                machineEvidence: row.machine_evidence_json
                  ? JSON.parse(String(row.machine_evidence_json))
                  : null,
                review: await getReview(String(row.id)),
                artifacts: JSON.parse(String(row.artifacts_json ?? "[]")),
                supersededAt: row.superseded_at,
                supersededReason: row.superseded_reason,
              }
            : null,
        }),
      ),
    );
  }

  function roleSummary(raw: unknown) {
    if (!raw) return null;
    const b = BotSchema.parse(JSON.parse(String(raw)));
    return {
      id: b.id,
      name: b.name,
      model: b.model,
      reasoningEffort: b.reasoningEffort,
      serviceTier: b.serviceTier,
      runtimeMode: b.runtimeMode,
    };
  }

  async function getRun(id: string) {
    const row = await db
      .prepare(
        "SELECT r.*, v.name AS frozen_template_name FROM workflow_light_runs r LEFT JOIN workflow_light_template_versions v ON v.template_id=r.template_id AND v.version=r.template_version WHERE r.id=?",
      )
      .get(id);
    if (!row) return undefined;
    const stages = await db
      .prepare(
        "SELECT s.*,a.id AS attempt_id,a.ordinal,a.phase,a.thread_id,a.turn_id,(SELECT p.turn_id FROM workflow_light_attempts p WHERE p.conversation_id=s.conversation_id AND p.stage_id=s.id LIMIT 1) AS conversation_turn_id,(SELECT p.thread_id FROM workflow_light_attempts p WHERE p.conversation_id=s.conversation_id AND p.stage_id=s.id LIMIT 1) AS conversation_thread_id,a.reply_id,a.result_text,a.result_digest,a.decision,a.reason,a.artifacts_json,a.executor_kind,a.process_id,a.exit_code,a.stderr,a.script_contract_id,a.machine_evidence_json,a.superseded_at,a.superseded_reason FROM workflow_light_stages s LEFT JOIN workflow_light_attempts a ON s.current_attempt_id=a.id WHERE s.run_id=? ORDER BY s.position",
      )
      .all(id);
    return WorkflowLightRunSchema.parse({
      id: row.id,
      templateId: row.template_id,
      templateVersion: row.template_version,
      templateName: row.frozen_template_name ?? null,
      name: row.name,
      workspacePath: row.workspace_path,
      workspaceIdentity: row.workspace_identity,
      preflightDigest: row.preflight_digest,
      roleBindings: JSON.parse(String(row.role_bindings_json ?? "{}")),
      description: row.description ?? "",
      materialRefs: WorkflowArtifactSchema.array()
        .parse(JSON.parse(String(row.material_refs_json ?? "[]")))
        .map(({ path, size, sha256 }) => ({ path, size, sha256 })),
      dataClassification: row.data_classification ?? undefined,
      archivedAt: row.archived_at ?? null,
      state: row.state,
      mode: "ordinary",
      revision: row.revision,
      stages: await Promise.all(
        stages.map(async (stage) => ({
          ...JSON.parse(String(stage.definition_json)),
          id: stage.id,
          producerConfig: roleSummary(stage.bot_snapshot_json),
          reviewerConfig: roleSummary(stage.reviewer_snapshot_json),
          position: stage.position,
          state: stage.state,
          conversationId: stage.conversation_id,
          revisionNote: stage.revision_note,
          blockReason: stage.block_reason,
          pendingQuestions:
            ["running", "waiting_collaboration"].includes(String(stage.state)) &&
            stage.conversation_id &&
            stage.conversation_turn_id
              ? [
                  ...new Set([
                    ...(
                      await db
                        .prepare(
                          "SELECT json_extract(q.value,'$.question') question FROM bot_messages m,json_each(json_extract(m.activity_json,'$.details.questions')) q WHERE m.conversation_id=? AND json_extract(m.activity_json,'$.kind')='structuredUserInput' AND json_extract(m.activity_json,'$.turnId')=? AND COALESCE(json_extract(m.activity_json,'$.details.approvalResolved'),0)<>1 ORDER BY m.seq",
                        )
                        .all(stage.conversation_id, stage.conversation_turn_id)
                    )
                      .map((q) => String(q.question ?? ""))
                      .filter(Boolean),
                    ...(await openClarifications(
                      db,
                      String(stage.conversation_id),
                      String(stage.conversation_thread_id),
                    )),
                  ]),
                ]
              : [],
          ...(stage.fanout_manifest_digest
            ? { tasks: await getFanoutTaskRuns(String(stage.id)) }
            : {}),
          attempt: stage.attempt_id
            ? {
                id: stage.attempt_id,
                ordinal: stage.ordinal,
                phase: stage.phase,
                executorKind: stage.executor_kind,
                processId: stage.process_id,
                scriptContractId: stage.script_contract_id,
                exitCode: stage.exit_code,
                stderr: stage.stderr,
                threadId: stage.thread_id,
                turnId: stage.turn_id,
                replyId: stage.reply_id,
                resultText: stage.result_text,
                resultDigest: stage.result_digest,
                decision: stage.decision,
                reason: stage.reason,
                review: await getReview(String(stage.attempt_id)),
                supersededAt: stage.superseded_at,
                supersededReason: stage.superseded_reason,
                machineEvidence: stage.machine_evidence_json
                  ? WorkflowMachineEvidenceSchema.parse(
                      JSON.parse(String(stage.machine_evidence_json)),
                    )
                  : null,
                artifacts: WorkflowArtifactSchema.array().parse(
                  JSON.parse(String(stage.artifacts_json ?? "[]")),
                ),
              }
            : null,
        })),
      ),
    });
  }

  async function listRunEvents(id: string, before?: number) {
    if (!(await db.prepare("SELECT id FROM workflow_light_runs WHERE id=?").get(id)))
      return undefined;
    const rows = await db
      .prepare(
        "SELECT * FROM workflow_light_events WHERE run_id=? AND (? IS NULL OR id<?) ORDER BY id DESC LIMIT 51",
      )
      .all(id, before ?? null, before ?? null);
    const page = rows.slice(0, 50),
      events = page.map((row) =>
        WorkflowRunEventSchema.parse({
          id: row.id,
          revision: row.revision,
          type: row.type,
          fromState: row.from_state,
          toState: row.to_state,
          stageId: row.stage_id,
          attemptId: row.attempt_id,
          detail: row.detail_json ? JSON.parse(String(row.detail_json)) : null,
          createdAt: row.created_at,
        }),
      );
    return { events, nextBefore: rows.length > 50 ? Number(page.at(-1)?.id) : null };
  }

  async function listRuns() {
    const rows = await db.prepare("SELECT id FROM workflow_light_runs ORDER BY rowid DESC").all();
    return Promise.all(rows.map((row) => getRun(String(row.id))));
  }

  async function listExecutionSlots(stageId: string) {
    const rows = await db
      .prepare(
        "SELECT id,task_key,state,current_attempt_id,definition_json FROM workflow_light_task_runs WHERE stage_id=? AND superseded_at IS NULL ORDER BY position",
      )
      .all(stageId);
    if (rows.length)
      return rows.map((row) => ({
        id: String(row.id),
        key: String(row.task_key),
        state: String(row.state),
        attemptId: row.current_attempt_id ?? null,
        definition: WorkflowLightStageDefinitionSchema.parse(
          JSON.parse(String(row.definition_json)),
        ),
      }));
    const stage = await db
      .prepare(
        "SELECT id,state,current_attempt_id,definition_json FROM workflow_light_stages WHERE id=?",
      )
      .get(stageId);
    return stage
      ? [
          {
            id: String(stage.id),
            key: "default",
            state: String(stage.state),
            attemptId: stage.current_attempt_id ?? null,
            definition: WorkflowLightStageDefinitionSchema.parse(
              JSON.parse(String(stage.definition_json)),
            ),
          },
        ]
      : [];
  }
  return {
    listAttempts,
    getMaterial,
    getArtifact,
    isWorkflowConversation,
    isWorkflowThread,
    reconciliationReceipt,
    getRun,
    listRunEvents,
    listRuns,
    listExecutionSlots,
  };
}
