import {
  WORKFLOW_ARTIFACT_SET_MAX_BYTES,
  WORKFLOW_ARTIFACT_SET_MAX_FILES,
  WORKFLOW_MANUAL_UPLOAD_FILE_MAX_BYTES,
  WORKFLOW_MANUAL_UPLOAD_TOTAL_MAX_BYTES,
  WorkflowArtifactSchema,
  WorkflowStorageSummarySchema,
} from "../api-schema.js";
import type { WorkflowArtifact } from "../workflow-light-artifacts.js";
import { workflowAvailableBytes } from "./storage-capacity.js";
import { type DB, verifyWorkflowWorkspace } from "./store-support.js";

type Version = {
  attemptId: string;
  stageId: string;
  current: boolean;
  accepted: boolean;
  artifacts: WorkflowArtifact[];
};
function index(files: WorkflowArtifact[]) {
  const byPath = new Map<string, WorkflowArtifact>();
  for (const f of files) {
    const known = byPath.get(f.snapshotPath);
    if (known && (known.size !== f.size || known.sha256 !== f.sha256))
      throw Error("Conflicting Workflow artifact index for one snapshot path.");
    byPath.set(f.snapshotPath, f);
  }
  return byPath;
}
function count(byPath: Map<string, WorkflowArtifact>) {
  return {
    files: byPath.size,
    indexedBytes: [...byPath.values()].reduce((sum, f) => sum + f.size, 0),
  };
}

/** Counts retained logical references, never claims physical APFS/NTFS allocation or removes files. */
export function summarizeWorkflowStorage(input: {
  inputs: WorkflowArtifact[];
  versions: Version[];
  supplemental: WorkflowArtifact[];
  availableBytes: number | null;
}) {
  const versions = input.versions.filter((v) => v.artifacts.length > 0);
  const current = index(versions.filter((v) => v.current).flatMap((v) => v.artifacts));
  const outputs = index(versions.flatMap((v) => v.artifacts));
  const history = index(versions.filter((v) => !v.current).flatMap((v) => v.artifacts));
  const accepted = index(versions.filter((v) => v.accepted).flatMap((v) => v.artifacts));
  // A snapshot referenced by both the current aggregate and old versions is counted only once.
  for (const path of current.keys()) history.delete(path);
  const stages = new Map<
    string,
    { stageId: string; total: number; historical: number; historicalAttemptIds: string[] }
  >();
  for (const v of versions) {
    const summary = stages.get(v.stageId) ?? {
      stageId: v.stageId,
      total: 0,
      historical: 0,
      historicalAttemptIds: [],
    };
    summary.total++;
    if (!v.current) {
      summary.historical++;
      summary.historicalAttemptIds.push(v.attemptId);
    }
    stages.set(v.stageId, summary);
  }
  return WorkflowStorageSummarySchema.parse({
    inputs: count(index(input.inputs)),
    outputs: count(outputs),
    historicalOutputs: count(history),
    acceptedOutputs: count(accepted),
    supplemental: count(index(input.supplemental)),
    managed: count(index([...outputs.values(), ...input.supplemental])),
    outputVersions: versions.length,
    historicalVersions: versions.filter((v) => !v.current).length,
    stageVersions: [...stages.values()],
    availableBytes: input.availableBytes,
    captureMaxBytes: WORKFLOW_ARTIFACT_SET_MAX_BYTES,
    captureMaxFiles: WORKFLOW_ARTIFACT_SET_MAX_FILES,
    manualUploadMaxBytes: WORKFLOW_MANUAL_UPLOAD_TOTAL_MAX_BYTES,
    manualUploadFileMaxBytes: WORKFLOW_MANUAL_UPLOAD_FILE_MAX_BYTES,
  });
}
function artifacts(raw: unknown) {
  return WorkflowArtifactSchema.array().parse(JSON.parse(String(raw ?? "[]")));
}

export function createStorageStore(db: DB) {
  async function getStorageSummary(id: string) {
    // Read the index in one transaction. Disk capacity follows the same workspace identity contract.
    const data = await db.readTransaction(async (tx) => {
      const run = await tx
        .prepare(
          "SELECT workspace_path,workspace_identity,material_refs_json FROM workflow_light_runs WHERE id=?",
        )
        .get(id);
      if (!run) return undefined;
      const rows = await tx
        .prepare(
          `SELECT a.id,a.stage_id,a.artifacts_json,a.decision,a.superseded_at,
          CASE WHEN a.task_id IS NULL THEN s.current_attempt_id=a.id ELSE t.current_attempt_id=a.id AND t.superseded_at IS NULL END AS is_current
          FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.id=a.stage_id
          LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id
          WHERE s.run_id=? ORDER BY s.position,a.ordinal`,
        )
        .all(id);
      const events = await tx
        .prepare(
          "SELECT detail_json FROM workflow_light_events WHERE run_id=? AND type='collaboration_material' ORDER BY id",
        )
        .all(id);
      return { run, rows, events };
    })();
    if (!data) return undefined;
    let availableBytes: number | null = null;
    try {
      const workspace = String(data.run.workspace_path);
      await verifyWorkflowWorkspace(
        workspace,
        typeof data.run.workspace_identity === "string" ? data.run.workspace_identity : null,
      );
      availableBytes = await workflowAvailableBytes(workspace);
    } catch {
      /* old or unavailable workspace: metadata history is still readable */
    }
    return summarizeWorkflowStorage({
      inputs: artifacts(data.run.material_refs_json),
      versions: data.rows.map((row) => ({
        attemptId: String(row.id),
        stageId: String(row.stage_id),
        current: Number(row.is_current) === 1 && !row.superseded_at,
        accepted: row.decision === "approve",
        artifacts: artifacts(row.artifacts_json),
      })),
      supplemental: data.events.flatMap((e) =>
        WorkflowArtifactSchema.array().parse(
          JSON.parse(String(e.detail_json ?? "{}")).artifacts ?? [],
        ),
      ),
      availableBytes,
    });
  }
  return { getStorageSummary };
}
