import { randomUUID } from "node:crypto";
import {
  WorkflowGroupConfigSchema,
  WorkflowGroupTemplateSchema,
  WorkflowLightStageDefinitionSchema,
  WorkflowLightTemplateSchema,
  WorkflowPublishedVersionSchema,
  type WorkflowGroupTemplateCreate,
  type WorkflowGroupTemplateEdit,
  type WorkflowLightTemplateCreate,
  type WorkflowLightTemplateEdit,
} from "../api-schema.js";
import { assertBots, resolveRoles } from "./store-roles.js";
import {
  WorkflowLightConflict,
  digest,
  freezeScriptContracts,
  type DB,
  type Tx,
} from "./store-support.js";

export function createTemplatesStore(db: DB) {
  async function getTemplate(id: string) {
    const row = await db
      .prepare(
        "SELECT * FROM workflow_light_templates WHERE id=? AND kind='pipeline' AND deleted_at IS NULL",
      )
      .get(id);
    return row
      ? WorkflowLightTemplateSchema.parse({
          id: row.id,
          name: row.name,
          description: row.description ?? undefined,
          revision: row.revision,
          publishedVersion: row.published_version,
          archivedAt: row.archived_at,
          stages: JSON.parse(String(row.stages_json)),
        })
      : undefined;
  }

  async function listTemplateVersions(id: string) {
    const rows = await db
      .prepare(
        "SELECT t.kind,v.version,v.name,v.description,v.draft_revision,v.stages_json,v.group_json FROM workflow_light_template_versions v JOIN workflow_light_templates t ON t.id=v.template_id WHERE v.template_id=? ORDER BY v.version DESC",
      )
      .all(id);
    return rows.map((row) =>
      WorkflowPublishedVersionSchema.parse({
        kind: row.kind,
        version: row.version,
        name: row.name,
        description: row.description ?? undefined,
        draftRevision: row.draft_revision,
        ...(row.kind === "group"
          ? { config: JSON.parse(String(row.group_json)) }
          : { stages: JSON.parse(String(row.stages_json)) }),
      }),
    );
  }

  async function listVersionInstances(templateId: string, version: number) {
    const t = await db
      .prepare(
        "SELECT t.kind FROM workflow_light_templates t JOIN workflow_light_template_versions v ON v.template_id=t.id WHERE t.id=? AND t.deleted_at IS NULL AND v.version=?",
      )
      .get(templateId, version);
    if (!t) return undefined;
    const kind = t.kind === "group" ? "group" : "pipeline";
    const sql =
      kind === "group"
        ? "FROM bot_conversations WHERE group_template_id=? AND group_template_version=? AND deleted_at IS NULL"
        : "FROM workflow_light_runs WHERE template_id=? AND template_version=?";
    const count = await db.prepare("SELECT COUNT(*) total " + sql).get(templateId, version);
    const rows = await db
      .prepare(
        "SELECT " +
          (kind === "group" ? "id,name" : "id,name,state,archived_at") +
          " " +
          sql +
          " ORDER BY rowid DESC LIMIT 50",
      )
      .all(templateId, version);
    return {
      kind,
      total: Number(count?.total ?? 0),
      instances: rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        ...(kind === "pipeline"
          ? { state: String(r.state), archivedAt: r.archived_at ? String(r.archived_at) : null }
          : {}),
      })),
    };
  }

  async function listBotTemplateReferences(botId: string) {
    // Query definitions and immutable versions, not copies of Sessions or BOT configuration.
    const rows = await db
      .prepare(`
      SELECT t.id,t.kind,t.name,t.archived_at,NULL AS version
      FROM workflow_light_templates t WHERE t.deleted_at IS NULL AND (
        (t.kind='pipeline' AND EXISTS(SELECT 1 FROM json_each(t.stages_json) s
          WHERE json_extract(s.value,'$.botId')=? OR json_extract(s.value,'$.reviewer.botId')=?)) OR
        (t.kind='group' AND EXISTS(SELECT 1 FROM json_each(json_extract(t.group_json,'$.botIds')) b WHERE b.value=?)))
      UNION ALL
      SELECT t.id,t.kind,t.name,t.archived_at,v.version
      FROM workflow_light_template_versions v JOIN workflow_light_templates t ON t.id=v.template_id
      WHERE t.deleted_at IS NULL AND (
        (t.kind='pipeline' AND EXISTS(SELECT 1 FROM json_each(v.stages_json) s
          WHERE json_extract(s.value,'$.botId')=? OR json_extract(s.value,'$.reviewer.botId')=?)) OR
        (t.kind='group' AND EXISTS(SELECT 1 FROM json_each(json_extract(v.group_json,'$.botIds')) b WHERE b.value=?)))
      ORDER BY name,id,version DESC
    `)
      .all(botId, botId, botId, botId, botId, botId);
    const result = new Map<
      string,
      {
        id: string;
        kind: "pipeline" | "group";
        name: string;
        archivedAt: string | null;
        draftReference: boolean;
        publishedVersions: number[];
      }
    >();
    for (const r of rows) {
      const id = String(r.id);
      const v = result.get(id) ?? {
        id,
        kind: r.kind === "group" ? "group" : "pipeline",
        name: String(r.name),
        archivedAt: r.archived_at ? String(r.archived_at) : null,
        draftReference: false,
        publishedVersions: [],
      };
      if (r.version === null) v.draftReference = true;
      else v.publishedVersions.push(Number(r.version));
      result.set(id, v);
    }
    return [...result.values()];
  }

  async function listTemplates() {
    const rows = await db
      .prepare(
        "SELECT id FROM workflow_light_templates WHERE kind='pipeline' AND deleted_at IS NULL ORDER BY rowid DESC",
      )
      .all();
    return Promise.all(rows.map((row) => getTemplate(String(row.id))));
  }

  async function createTemplate(input: WorkflowLightTemplateCreate) {
    const id = await db.transaction(async (tx) => {
      const existing = await tx
        .prepare(
          "SELECT id,request_digest,kind,deleted_at FROM workflow_light_templates WHERE request_id=?",
        )
        .get(input.requestId);
      const hash = digest(input);
      if (existing) {
        if (existing.deleted_at || existing.kind !== "pipeline" || existing.request_digest !== hash)
          throw new WorkflowLightConflict("Request ID was reused with a different template.");
        return String(existing.id);
      }
      resolveRoles(input.stages);
      await assertBots(tx, input.stages);
      const newId = randomUUID();
      await tx
        .prepare(
          "INSERT INTO workflow_light_templates(id,request_id,request_digest,name,stages_json,revision,description) VALUES(?,?,?,?,?,1,?)",
        )
        .run(
          newId,
          input.requestId,
          hash,
          input.name,
          JSON.stringify(input.stages),
          input.description ?? null,
        );
      return newId;
    })();
    return (await getTemplate(id))!;
  }

  async function editTemplate(id: string, input: WorkflowLightTemplateEdit) {
    await db.transaction(async (tx) => {
      resolveRoles(input.stages);
      await assertBots(tx, input.stages);
      const changed = await tx
        .prepare(
          "UPDATE workflow_light_templates SET name=?,stages_json=?,description=COALESCE(?,description),revision=revision+1 WHERE id=? AND revision=? AND archived_at IS NULL AND kind='pipeline' RETURNING id",
        )
        .get(
          input.name,
          JSON.stringify(input.stages),
          input.description ?? null,
          id,
          input.expectedRevision,
        );
      if (!changed) throw new WorkflowLightConflict("Template revision changed or not found.");
    })();
    return (await getTemplate(id))!;
  }

  async function publishTemplateRow(id: string, revision: number, kind: "pipeline" | "group") {
    await db.transaction(async (tx) => {
      const row = await tx
        .prepare(
          "SELECT * FROM workflow_light_templates WHERE id=? AND revision=? AND archived_at IS NULL AND kind=?",
        )
        .get(id, revision, kind);
      if (!row) throw new WorkflowLightConflict("Template revision changed or not found.");
      const prior = await tx
        .prepare(
          "SELECT version FROM workflow_light_template_versions WHERE template_id=? AND draft_revision=?",
        )
        .get(id, revision);
      if (prior) return;
      const bots =
        kind === "group"
          ? WorkflowGroupConfigSchema.parse(JSON.parse(String(row.group_json))).botIds.map(
              (botId) => ({ botId }),
            )
          : WorkflowLightStageDefinitionSchema.array().parse(JSON.parse(String(row.stages_json)));
      await assertBots(tx, bots);
      const publishedStages =
        kind === "pipeline"
          ? JSON.stringify(
              freezeScriptContracts(
                WorkflowLightStageDefinitionSchema.array().parse(
                  JSON.parse(String(row.stages_json)),
                ),
              ),
            )
          : String(row.stages_json);
      const version = Number(row.published_version ?? 0) + 1;
      await tx
        .prepare(
          "INSERT INTO workflow_light_template_versions(template_id,version,name,stages_json,draft_revision,group_json,description) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          id,
          version,
          row.name,
          publishedStages,
          revision,
          row.group_json,
          row.description ?? null,
        );
      await tx
        .prepare("UPDATE workflow_light_templates SET published_version=? WHERE id=?")
        .run(version, id);
    })();
  }

  async function publishTemplate(id: string, revision: number) {
    await publishTemplateRow(id, revision, "pipeline");
    return (await getTemplate(id))!;
  }

  async function archiveTemplateRow(id: string, revision: number, kind: "pipeline" | "group") {
    await db.transaction(async (tx) => {
      const row = await tx
        .prepare(
          "SELECT archived_at FROM workflow_light_templates WHERE id=? AND revision=? AND kind=? AND deleted_at IS NULL",
        )
        .get(id, revision, kind);
      if (!row) throw new WorkflowLightConflict("Template revision changed or not found.");
      if (row.archived_at) return;
      // A published Run already has a frozen stage/BOT plan. Archiving only stops new instances.
      await tx
        .prepare("UPDATE workflow_light_templates SET archived_at=?,revision=revision+1 WHERE id=?")
        .run(new Date().toISOString(), id);
    })();
  }

  async function deleteDraftTemplate(id: string, revision: number, kind: "pipeline" | "group") {
    await db.transaction(async (tx) => {
      const row = await tx
        .prepare(
          "SELECT id FROM workflow_light_templates WHERE id=? AND revision=? AND kind=? AND published_version IS NULL AND deleted_at IS NULL",
        )
        .get(id, revision, kind);
      if (
        !row ||
        (await tx
          .prepare(
            "SELECT version FROM workflow_light_template_versions WHERE template_id=? LIMIT 1",
          )
          .get(id)) ||
        (await tx.prepare("SELECT id FROM workflow_light_runs WHERE template_id=? LIMIT 1").get(id))
      )
        throw new WorkflowLightConflict(
          "Only an unchanged never-published draft without runs can be deleted.",
        );
      const now = new Date().toISOString();
      await tx
        .prepare(
          "UPDATE workflow_light_templates SET deleted_at=?,archived_at=?,revision=revision+1 WHERE id=?",
        )
        .run(now, now, id);
    })();
  }

  async function archiveTemplate(id: string, revision: number) {
    await archiveTemplateRow(id, revision, "pipeline");
    return (await getTemplate(id))!;
  }

  async function getGroupTemplate(id: string) {
    const row = await db
      .prepare(
        "SELECT * FROM workflow_light_templates WHERE id=? AND kind='group' AND deleted_at IS NULL",
      )
      .get(id);
    const pub = row?.published_version
      ? await db
          .prepare(
            "SELECT group_json FROM workflow_light_template_versions WHERE template_id=? AND version=?",
          )
          .get(id, row.published_version)
      : undefined;
    return row
      ? WorkflowGroupTemplateSchema.parse({
          id: row.id,
          name: row.name,
          description: row.description ?? undefined,
          revision: row.revision,
          publishedVersion: row.published_version,
          archivedAt: row.archived_at,
          publishedConfig: pub ? JSON.parse(String(pub.group_json)) : null,
          ...JSON.parse(String(row.group_json)),
        })
      : undefined;
  }

  async function listGroupTemplates() {
    const rows = await db
      .prepare(
        "SELECT id FROM workflow_light_templates WHERE kind='group' AND deleted_at IS NULL ORDER BY rowid DESC",
      )
      .all();
    return Promise.all(rows.map((row) => getGroupTemplate(String(row.id))));
  }

  async function createGroupTemplate(input: WorkflowGroupTemplateCreate) {
    const id = await db.transaction(async (tx) => {
      const existing = await tx
        .prepare(
          "SELECT id,request_digest,kind,deleted_at FROM workflow_light_templates WHERE request_id=?",
        )
        .get(input.requestId);
      const hash = digest(input);
      if (existing) {
        if (existing.deleted_at || existing.kind !== "group" || existing.request_digest !== hash)
          throw new WorkflowLightConflict("Request ID was reused with a different template.");
        return String(existing.id);
      }
      await assertBots(
        tx,
        input.botIds.map((botId) => ({ botId })),
      );
      const id = randomUUID();
      await tx
        .prepare(
          "INSERT INTO workflow_light_templates(id,request_id,request_digest,name,stages_json,revision,kind,group_json,description) VALUES(?,?,?,?,'[]',1,'group',?,?)",
        )
        .run(
          id,
          input.requestId,
          hash,
          input.name,
          JSON.stringify({ botIds: input.botIds, defaultBotId: input.defaultBotId }),
          input.description ?? null,
        );
      return id;
    })();
    return (await getGroupTemplate(id))!;
  }

  async function editGroupTemplate(id: string, input: WorkflowGroupTemplateEdit) {
    await db.transaction(async (tx) => {
      await assertBots(
        tx,
        input.botIds.map((botId) => ({ botId })),
      );
      const changed = await tx
        .prepare(
          "UPDATE workflow_light_templates SET name=?,group_json=?,description=COALESCE(?,description),revision=revision+1 WHERE id=? AND revision=? AND archived_at IS NULL AND kind='group' RETURNING id",
        )
        .get(
          input.name,
          JSON.stringify({ botIds: input.botIds, defaultBotId: input.defaultBotId }),
          input.description ?? null,
          id,
          input.expectedRevision,
        );
      if (!changed) throw new WorkflowLightConflict("Template revision changed or not found.");
    })();
    return (await getGroupTemplate(id))!;
  }

  async function publishGroupTemplate(id: string, revision: number) {
    await publishTemplateRow(id, revision, "group");
    return (await getGroupTemplate(id))!;
  }

  async function archiveGroupTemplate(id: string, revision: number) {
    await archiveTemplateRow(id, revision, "group");
    return (await getGroupTemplate(id))!;
  }

  async function getGroupVersion(tx: Tx, id: string, version: number) {
    const row = await tx
      .prepare(
        "SELECT v.group_json FROM workflow_light_template_versions v JOIN workflow_light_templates t ON v.template_id=t.id WHERE v.template_id=? AND v.version=? AND t.archived_at IS NULL AND t.kind='group'",
      )
      .get(id, version);
    if (!row) throw new WorkflowLightConflict("Publish the selected Group version first.");
    const cfg = WorkflowGroupConfigSchema.parse(JSON.parse(String(row.group_json)));
    await assertBots(
      tx,
      cfg.botIds.map((botId) => ({ botId })),
    );
    return cfg;
  }
  return {
    getTemplate,
    listTemplateVersions,
    listVersionInstances,
    listBotTemplateReferences,
    listTemplates,
    createTemplate,
    editTemplate,
    publishTemplate,
    deleteDraftTemplate,
    archiveTemplate,
    getGroupTemplate,
    listGroupTemplates,
    createGroupTemplate,
    editGroupTemplate,
    publishGroupTemplate,
    archiveGroupTemplate,
    getGroupVersion,
  };
}
