import { createHash } from "node:crypto";
import { lstat, mkdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  WorkflowArtifactSchema,
  type Bot,
  type WorkflowLightStageDefinition,
} from "../api-schema.js";
import type { connect } from "../libsql-database.js";
import {
  inspectWorkflowMaterials,
  verifyWorkflowArtifacts,
  type WorkflowArtifact,
} from "../workflow-light-artifacts.js";
export type DB = ReturnType<typeof connect>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export class WorkflowLightConflict extends Error {}
// Directory layout, not a second sandbox. Codex retains execution permissions.
export async function ensureWorkflowDirectory(root: string, parts: string[]) {
  let path = root;
  if ((await realpath(root)) !== root) throw new WorkflowLightConflict("Workspace root changed.");
  for (const part of parts) {
    if (!part || part === "." || part === ".." || /[\\/]/.test(part))
      throw new WorkflowLightConflict("Invalid workspace directory segment.");
    path = join(path, part);
    await mkdir(path, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    const info = await lstat(path);
    if (!info.isDirectory() || info.isSymbolicLink() || (await realpath(path)) !== path)
      throw new WorkflowLightConflict("Workflow workspace path is not a real directory.");
  }
  return path;
}

// Business identity only; no new permission or sandbox. The native filesystem identifies the chosen directory.
export async function workflowWorkspaceIdentity(path: string) {
  const info = await stat(path, { bigint: true });
  if (!info.isDirectory())
    throw new WorkflowLightConflict("Workflow workspace is not a directory.");
  return createHash("sha256")
    .update(String(info.dev) + ":" + String(info.ino) + ":" + String(info.birthtimeNs))
    .digest("hex");
}
export async function verifyWorkflowWorkspace(path: string, expected?: string | null) {
  if (expected && (await workflowWorkspaceIdentity(path)) !== expected)
    throw new WorkflowLightConflict(
      "The chosen workspace directory has changed. Select and confirm the workspace again; no execution was sent.",
    );
}

export async function readConfiguredMaterials(input: {
  workspacePath: string;
  materialPaths?: string[];
  dataClassification?: string;
  materialAuthorization?: boolean;
}) {
  if (input.dataClassification === "internal" && !input.materialAuthorization)
    throw new WorkflowLightConflict(
      "Confirm authorization for internal materials before inspection.",
    );
  try {
    return await inspectWorkflowMaterials(input.workspacePath, input.materialPaths ?? []);
  } catch {
    throw new WorkflowLightConflict(
      "A selected material is missing, changed, linked, or exceeds the input size limit.",
    );
  }
}
export async function verifiedStoredMaterials(raw: unknown) {
  const refs = WorkflowArtifactSchema.array().parse(JSON.parse(String(raw ?? "[]")));
  try {
    await verifyWorkflowArtifacts(refs);
  } catch {
    throw new WorkflowLightConflict(
      "An approved source material changed. Restore its exact version or create a new reviewed instance.",
    );
  }
  return refs;
}
// Select only accepted snapshots. This is a handoff contract, not filesystem isolation.
export type AcceptedInputRow = Awaited<ReturnType<ReturnType<Tx["prepare"]>["all"]>>[number];
export function selectAcceptedInputs(
  earlier: AcceptedInputRow[],
  definition: WorkflowLightStageDefinition,
) {
  const refs = definition.inputRefs;
  const artifacts: WorkflowArtifact[] = [];
  const textRows: AcceptedInputRow[] = [];
  const selected = refs === undefined ? undefined : [...refs];
  if (selected && definition.fanout) {
    const { sourceStageIndex, manifestPath } = definition.fanout;
    if (
      !selected.some(
        (r) => r.sourceStageIndex === sourceStageIndex && (!r.path || r.path === manifestPath),
      )
    )
      selected.push({ sourceStageIndex, path: manifestPath });
  }
  for (const row of earlier) {
    const all = WorkflowArtifactSchema.array().parse(
      JSON.parse(String(row.artifacts_json ?? "[]")),
    );
    const matching = selected?.filter((ref) => ref.sourceStageIndex === Number(row.position));
    if (matching === undefined || matching.some((r) => !r.path)) {
      artifacts.push(...all);
      textRows.push(row);
    } else {
      for (const ref of matching) {
        const exact = all.find((a) => a.path === ref.path);
        if (!exact)
          throw new WorkflowLightConflict(
            "Declared upstream artifact is missing from its accepted version.",
          );
        artifacts.push(exact);
      }
    }
  }
  if (selected?.some((ref) => !earlier.some((r) => Number(r.position) === ref.sourceStageIndex)))
    throw new WorkflowLightConflict("Selected upstream stage is not accepted.");
  return { artifacts, textRows };
}

export function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function scriptContractId(script: { command: string[]; timeoutMs: number }) {
  return digest({
    version: 1,
    executor: "codex-command-exec",
    command: script.command,
    timeoutMs: script.timeoutMs,
  });
}
export function freezeScriptContracts(stages: WorkflowLightStageDefinition[]) {
  return stages.map((s) =>
    s.script ? { ...s, script: { ...s.script, contractId: scriptContractId(s.script) } } : s,
  );
}

export async function assertWorkflowLightBotUnreferenced(tx: Tx, id: string) {
  const template = await tx
    .prepare(
      `SELECT 1 FROM workflow_light_templates t, json_each(t.stages_json) s WHERE t.archived_at IS NULL AND (json_extract(s.value,'$.botId')=? OR json_extract(s.value,'$.reviewer.botId')=?) UNION ALL SELECT 1 FROM workflow_light_template_versions v JOIN workflow_light_templates t ON v.template_id=t.id, json_each(v.stages_json) s WHERE t.archived_at IS NULL AND (json_extract(s.value,'$.botId')=? OR json_extract(s.value,'$.reviewer.botId')=?) LIMIT 1`,
    )
    .get(id, id, id, id);
  const group = await tx
    .prepare(
      `SELECT 1 FROM workflow_light_templates t,json_each(json_extract(t.group_json,'$.botIds')) b WHERE t.archived_at IS NULL AND t.kind='group' AND b.value=?
  UNION ALL SELECT 1 FROM workflow_light_template_versions v JOIN workflow_light_templates t ON v.template_id=t.id,json_each(json_extract(v.group_json,'$.botIds')) b WHERE t.archived_at IS NULL AND t.kind='group' AND b.value=? LIMIT 1`,
    )
    .get(id, id);
  if (template || group)
    throw new WorkflowLightConflict("Remove active Workflow template references before archiving.");
  const run = await tx
    .prepare(
      `SELECT 1 FROM workflow_light_stages s JOIN workflow_light_runs r ON s.run_id=r.id WHERE r.state NOT IN ('completed','cancelled') AND (json_extract(s.definition_json,'$.botId')=? OR json_extract(s.definition_json,'$.reviewer.botId')=?) LIMIT 1`,
    )
    .get(id, id);
  if (run)
    throw new WorkflowLightConflict("Finish or cancel active Workflow runs before archiving.");
}

export type Reservation = {
  id: string;
  kind: "producer" | "reviewer";
  stageId: string;
  runId: string;
  conversationId: string;
  workspacePath: string;
  workspaceIdentity?: string | null;
  bot: Bot;
  prompt: string;
  outputFiles: string[];
  inputArtifacts: WorkflowArtifact[];
  taskId?: string;
  taskKey?: string;
  sharedSession?: boolean;
  siblings?: Reservation[];
  collaborative?: boolean;
  continuationThreadId?: string;
};
