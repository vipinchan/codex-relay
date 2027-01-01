import { randomUUID } from "node:crypto";
import { WorkflowLightStageDefinitionSchema } from "../api-schema.js";
import { verifyWorkflowArtifacts, type WorkflowArtifact } from "../workflow-light-artifacts.js";
import { appendRunEvent } from "./store-events.js";
import type { createExecutionCoreStore } from "./store-execution-core.js";
import {
  WorkflowLightConflict,
  scriptContractId,
  selectAcceptedInputs,
  verifiedStoredMaterials,
  verifyWorkflowWorkspace,
  type DB,
} from "./store-support.js";

export function createManualScriptStore(
  db: DB,
  executionCore: Pick<ReturnType<typeof createExecutionCoreStore>, "finalizeCandidate">,
) {
  const { finalizeCandidate } = executionCore;
  async function manualReceipt(runId: string, revision: number, attemptId: string) {
    const a = await db
      .prepare(
        "SELECT a.id,r.workspace_path,r.workspace_identity,r.material_refs_json,s.definition_json FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.current_attempt_id=a.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE r.id=? AND r.revision=? AND r.state='waiting_manual' AND a.id=? AND a.phase='waiting_manual'",
      )
      .get(runId, revision, attemptId);
    if (!a) throw new WorkflowLightConflict("Manual stage revision changed.");
    await verifyWorkflowWorkspace(
      String(a.workspace_path),
      typeof a.workspace_identity === "string" ? a.workspace_identity : null,
    );
    await verifiedStoredMaterials(a.material_refs_json);
    return {
      id: String(a.id),
      workspacePath: String(a.workspace_path),
      workspaceIdentity: typeof a.workspace_identity === "string" ? a.workspace_identity : null,
      outputFiles:
        WorkflowLightStageDefinitionSchema.parse(JSON.parse(String(a.definition_json)))
          .outputFiles ?? [],
    };
  }

  async function completeManual(
    runId: string,
    revision: number,
    attemptId: string,
    text: string,
    artifacts: WorkflowArtifact[],
  ) {
    return db.transaction(async (tx) => {
      const a = await tx
        .prepare(
          "SELECT a.*,s.run_id,s.position,s.definition_json,r.state run_state,r.workspace_path,r.workspace_identity,r.material_refs_json FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.current_attempt_id=a.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE r.id=? AND r.revision=? AND r.state='waiting_manual' AND a.id=? AND a.phase='waiting_manual'",
        )
        .get(runId, revision, attemptId);
      if (!a) throw new WorkflowLightConflict("Manual stage revision changed.");
      await verifyWorkflowWorkspace(
        String(a.workspace_path),
        typeof a.workspace_identity === "string" ? a.workspace_identity : null,
      );
      await verifiedStoredMaterials(a.material_refs_json);
      const earlier = await tx
        .prepare(
          "SELECT s.position,a.artifacts_json FROM workflow_light_stages s JOIN workflow_light_attempts a ON a.id=s.current_attempt_id WHERE s.run_id=? AND s.position<? AND s.state='accepted' AND a.decision='approve' ORDER BY s.position",
        )
        .all(runId, a.position);
      if (earlier.length !== Number(a.position))
        throw new WorkflowLightConflict("Upstream not accepted.");
      const def = WorkflowLightStageDefinitionSchema.parse(JSON.parse(String(a.definition_json)));
      await verifyWorkflowArtifacts(selectAcceptedInputs(earlier, def).artifacts);
      return finalizeCandidate(tx, a, "completed", text, true, artifacts);
    })();
  }

  async function approveScript(runId: string, revision: number) {
    return db.transaction(async (tx) => {
      const a = await tx
        .prepare(
          "SELECT a.*,s.run_id,s.position,s.definition_json,r.workspace_path,r.workspace_identity,r.material_refs_json FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.current_attempt_id=a.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE r.id=? AND r.revision=? AND r.state='waiting_script' AND a.phase='waiting_script'",
        )
        .get(runId, revision);
      if (!a) throw new WorkflowLightConflict("Script stage revision changed.");
      await verifyWorkflowWorkspace(
        String(a.workspace_path),
        typeof a.workspace_identity === "string" ? a.workspace_identity : null,
      );
      const materials = await verifiedStoredMaterials(a.material_refs_json);
      const def = WorkflowLightStageDefinitionSchema.parse(JSON.parse(String(a.definition_json)));
      if (!def.script) throw new WorkflowLightConflict("Script configuration missing.");
      const contractId = scriptContractId(def.script);
      if (def.script.contractId && def.script.contractId !== contractId)
        throw new WorkflowLightConflict("Published script contract changed.");
      const earlier = await tx
        .prepare(
          "SELECT s.position,a.artifacts_json FROM workflow_light_stages s JOIN workflow_light_attempts a ON a.id=s.current_attempt_id WHERE s.run_id=? AND s.position<? AND s.state='accepted' AND a.decision='approve' ORDER BY s.position",
        )
        .all(runId, a.position);
      if (earlier.length !== Number(a.position))
        throw new WorkflowLightConflict("Upstream not accepted.");
      const { artifacts: inputArtifacts } = selectAcceptedInputs(earlier, def);
      await verifyWorkflowArtifacts(inputArtifacts);
      const processId = randomUUID();
      await appendRunEvent(
        tx,
        runId,
        revision,
        "script_approved",
        String(a.stage_id),
        String(a.id),
        { contractId },
      );
      await tx
        .prepare(
          "UPDATE workflow_light_attempts SET phase='sent_unknown',process_id=?,script_contract_id=? WHERE id=?",
        )
        .run(processId, contractId, a.id);
      await tx
        .prepare("UPDATE workflow_light_stages SET state='running' WHERE id=?")
        .run(a.stage_id);
      await tx
        .prepare("UPDATE workflow_light_runs SET state='running',revision=revision+1 WHERE id=?")
        .run(runId);
      return {
        id: String(a.id),
        runId,
        workspacePath: String(a.workspace_path),
        workspaceIdentity: typeof a.workspace_identity === "string" ? a.workspace_identity : null,
        processId,
        script: { ...def.script, contractId },
        outputFiles: def.outputFiles ?? [],
        inputArtifacts: [...materials, ...inputArtifacts],
      };
    })();
  }

  async function finishScript(
    attemptId: string,
    processId: string,
    result: { exitCode: number; stdout: string; stderr: string },
    artifacts: WorkflowArtifact[],
    artifactError?: string,
  ) {
    return db.transaction(async (tx) => {
      const a = await tx
        .prepare(
          "SELECT a.*,s.run_id,s.position,s.definition_json,r.state run_state FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.current_attempt_id=a.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE a.id=? AND a.process_id=? AND a.executor_kind='script' AND a.phase='sent_unknown'",
        )
        .get(attemptId, processId);
      if (!a) return;
      await tx
        .prepare("UPDATE workflow_light_attempts SET exit_code=?,stderr=? WHERE id=?")
        .run(result.exitCode, result.stderr.slice(0, 100000), attemptId);
      return finalizeCandidate(
        tx,
        a,
        result.exitCode === 0 ? "completed" : "failed",
        result.stdout || "Exit code: " + result.exitCode,
        result.exitCode === 0,
        artifacts,
        result.exitCode === 0
          ? artifactError
          : "Native Codex command exited " + result.exitCode + ": " + result.stderr.slice(0, 500),
      );
    })();
  }
  return { manualReceipt, completeManual, approveScript, finishScript };
}
