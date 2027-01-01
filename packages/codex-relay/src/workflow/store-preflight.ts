import { randomUUID } from "node:crypto";
import {
  WorkflowGroupConfigSchema,
  WorkflowLightStageDefinitionSchema,
  WorkflowPreflightRequestSchema,
  WorkflowPreflightResponseSchema,
  type WorkflowLightRunCreate,
  type WorkflowPreflightRequest,
} from "../api-schema.js";
import type { createQueriesStore } from "./store-queries.js";
import { assertBots, frozenBot, resolveRoles } from "./store-roles.js";
import {
  WorkflowLightConflict,
  digest,
  freezeScriptContracts,
  readConfiguredMaterials,
  workflowWorkspaceIdentity,
  type DB,
  type Tx,
} from "./store-support.js";

export function createPreflightStore(
  db: DB,
  queries: Pick<ReturnType<typeof createQueriesStore>, "getRun">,
) {
  const { getRun } = queries;
  async function preflightIn(tx: Tx, input: WorkflowPreflightRequest) {
    const row = await tx
      .prepare(
        "SELECT v.stages_json,v.group_json,v.name,v.description,v.draft_revision FROM workflow_light_template_versions v JOIN workflow_light_templates t ON t.id=v.template_id WHERE v.template_id=? AND v.version=? AND t.kind=? AND t.archived_at IS NULL",
      )
      .get(input.templateId, input.templateVersion, input.kind);
    if (!row) throw new WorkflowLightConflict("Published template version is no longer available.");
    const sourceStages =
      input.kind === "pipeline"
        ? WorkflowLightStageDefinitionSchema.array().parse(JSON.parse(String(row.stages_json)))
        : [];
    const group =
      input.kind === "group"
        ? WorkflowGroupConfigSchema.parse(JSON.parse(String(row.group_json)))
        : undefined;
    if (group && Object.keys(input.roleBindings ?? {}).length)
      throw new WorkflowLightConflict(
        "Group uses its selected member configuration; role slots are Pipeline only.",
      );
    const { stages, slots } = resolveRoles(sourceStages, input.roleBindings);
    await assertBots(tx, group ? group.botIds.map((botId) => ({ botId })) : stages);
    const ids = [
      ...new Set(
        group
          ? group.botIds
          : stages.flatMap((s) => [s.botId, s.reviewer?.botId].filter((x): x is string => !!x)),
      ),
    ].sort();
    const snapshots = await Promise.all(ids.map((id) => frozenBot(tx, id)));
    const workspaceIdentity = await workflowWorkspaceIdentity(input.workspacePath);
    if (input.kind === "group" && (input.materialPaths?.length || input.dataClassification))
      throw new WorkflowLightConflict("Materials are Pipeline only.");
    const materials = await readConfiguredMaterials(input);
    const materialRefs = materials.map(({ path, size, sha256 }) => ({ path, size, sha256 }));
    const fingerprint = digest({
      workspaceIdentity,
      materialRefs,
      input: WorkflowPreflightRequestSchema.parse(input),
      template: {
        name: row.name,
        description: row.description ?? undefined,
        draftRevision: row.draft_revision,
        stages,
        group,
      },
      snapshots,
    });
    return WorkflowPreflightResponseSchema.parse({
      ...input,
      digest: fingerprint,
      workspaceIdentity,
      mode: "ordinary",
      materialRefs,
      templateDescription: row.description ?? undefined,
      slots,
      roles: snapshots.map((b) => ({
        id: b.id,
        name: b.name,
        model: b.model,
        runtimeMode: b.runtimeMode,
      })),
      steps: stages.map((s) => ({
        name: s.name,
        executorKind: s.executorKind ?? "agent",
        interactionMode: s.interactionMode,
        botId: s.botId,
        reviewerBotId: s.reviewer?.botId,
        requireApproval: s.requireApproval,
        autoReworkLimit: s.autoReworkLimit,
        inputRefs: s.inputRefs,
        validatorId: s.validatorId,
        fanout: s.fanout,
      })),
    });
  }

  async function preflight(input: WorkflowPreflightRequest) {
    return db.transaction(async (tx) => preflightIn(tx, input))();
  }

  async function verifyPreflight(
    tx: Tx,
    input: WorkflowLightRunCreate,
    kind: "pipeline" | "group",
  ) {
    if (!input.preflightDigest) {
      if (input.materialPaths?.length || input.dataClassification)
        throw new WorkflowLightConflict("Confirm material references before creating an instance.");
      return;
    }
    const p = await preflightIn(tx, {
      kind,
      templateId: input.templateId,
      templateVersion: input.templateVersion,
      name: input.name,
      description: input.description,
      materialPaths: input.materialPaths,
      dataClassification: input.dataClassification,
      materialAuthorization: input.materialAuthorization,
      workspacePath: input.workspacePath,
      roleBindings: input.roleBindings,
    });
    if (p.digest !== input.preflightDigest)
      throw new WorkflowLightConflict("Preflight changed. Review the configuration again.");
    return p;
  }

  async function createRun(input: WorkflowLightRunCreate) {
    const id = await db.transaction(async (tx) => {
      const hash = digest(input);
      const existing = await tx
        .prepare("SELECT id,request_digest FROM workflow_light_runs WHERE request_id=?")
        .get(input.requestId);
      if (existing) {
        if (existing.request_digest !== hash)
          throw new WorkflowLightConflict("Request ID was reused with a different run.");
        return String(existing.id);
      }
      const preflight = await verifyPreflight(tx, input, "pipeline");
      const materials = await readConfiguredMaterials(input);
      if (
        preflight &&
        digest(materials.map(({ path, size, sha256 }) => ({ path, size, sha256 }))) !==
          digest(preflight.materialRefs ?? [])
      )
        throw new WorkflowLightConflict("Material changed after preflight.");
      const version = await tx
        .prepare(
          "SELECT v.stages_json FROM workflow_light_template_versions v JOIN workflow_light_templates t ON v.template_id=t.id WHERE v.template_id=? AND v.version=? AND t.archived_at IS NULL AND t.kind='pipeline'",
        )
        .get(input.templateId, input.templateVersion);
      if (!version) throw new WorkflowLightConflict("Publish the selected template version first.");
      const { stages } = resolveRoles(
        freezeScriptContracts(
          WorkflowLightStageDefinitionSchema.array().parse(JSON.parse(String(version.stages_json))),
        ),
        input.roleBindings,
      );
      await assertBots(tx, stages);
      const runId = randomUUID();
      await tx
        .prepare(
          "INSERT INTO workflow_light_runs(id,request_id,request_digest,template_id,template_version,name,workspace_path,workspace_identity,preflight_digest,role_bindings_json,description,material_refs_json,data_classification,state,revision) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'draft',1)",
        )
        .run(
          runId,
          input.requestId,
          hash,
          input.templateId,
          input.templateVersion,
          input.name,
          input.workspacePath,
          await workflowWorkspaceIdentity(input.workspacePath),
          input.preflightDigest ?? null,
          JSON.stringify(input.roleBindings ?? {}),
          input.description ?? "",
          JSON.stringify(materials),
          input.dataClassification ?? null,
        );
      for (const [position, stage] of stages.entries()) {
        const snapshot = stage.botId ? await frozenBot(tx, stage.botId) : null;
        const reviewerSnapshot = stage.reviewer ? await frozenBot(tx, stage.reviewer.botId) : null;
        await tx
          .prepare(
            "INSERT INTO workflow_light_stages(id,run_id,position,definition_json,state,conversation_id,bot_snapshot_json,reviewer_snapshot_json) VALUES(?,?,?,?,'pending',NULL,?,?)",
          )
          .run(
            randomUUID(),
            runId,
            position,
            JSON.stringify(stage),
            snapshot ? JSON.stringify(snapshot) : null,
            reviewerSnapshot ? JSON.stringify(reviewerSnapshot) : null,
          );
      }
      return runId;
    })();
    return (await getRun(id))!;
  }
  return { preflight, verifyPreflight, createRun };
}
