import { randomUUID, createHash } from "node:crypto";
import { chmod, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

import {
  BotConversationSchema,
  BotSessionBindingSchema,
  BotMemorySchema,
  BotMessageSchema,
  BotMessageRuntimeSchema,
  BotSchema,
  ChatMessageSchema,
  PromptAttachmentSummarySchema,
  PromptSkillSchema,
  type Bot,
  type BotConversation,
  type BotMemory,
  type BotMessage,
  type BotMessageRuntime,
  type ChatMessage,
  type PromptAttachment,
  type PromptSkill,
  type WorkflowLightRunCreate,
} from "./api-schema.js";
import { connect } from "./libsql-database.js";
import {
  assertWorkflowLightBotUnreferenced,
  createWorkflowLightStore,
  WorkflowLightConflict,
  workflowWorkspaceIdentity,
  verifyWorkflowWorkspace,
} from "./workflow-light-store.js";

type BotInput = Pick<Bot, "name" | "color" | "instructions" | "runtimeMode"> &
  Partial<
    Pick<Bot, "model" | "reasoningEffort" | "serviceTier" | "preferredSkills" | "preferredPlugins">
  >;
type BotPatch = Partial<Omit<BotInput, "model" | "reasoningEffort" | "serviceTier">> & {
  model?: string | null;
  reasoningEffort?: Bot["reasoningEffort"] | null;
  serviceTier?: string | null;
};
type ConversationInput =
  | { kind: "direct"; botId: string; workspacePath: string }
  | {
      kind: "group";
      name: string;
      workspacePath: string;
      botIds: string[];
      defaultBotId: string;
    };

export class BotArchivedError extends Error {}

export type BotStore = Awaited<ReturnType<typeof createBotStore>>;

export async function createBotStore(path: string) {
  if (path !== ":memory:") {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await chmod(dirname(path), 0o700);
  }
  const db = connect(path);
  const requiresFtsBackfill = !(await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name = 'bot_messages_fts_update'",
    )
    .get());
  await db.exec(`
    CREATE TABLE IF NOT EXISTS bots (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL,
      instructions TEXT NOT NULL, model TEXT, reasoning_effort TEXT,
      service_tier TEXT, runtime_mode TEXT NOT NULL,
      preferred_skills_json TEXT NOT NULL DEFAULT '[]',
      preferred_plugins_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, archived_at TEXT
    );
    CREATE TABLE IF NOT EXISTS bot_conversations (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL,
      workspace_path TEXT NOT NULL, direct_bot_id TEXT, default_bot_id TEXT,
      last_seq INTEGER NOT NULL DEFAULT 0, preferences_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS bot_group_members (
      conversation_id TEXT NOT NULL, bot_id TEXT NOT NULL,
      position INTEGER NOT NULL, left_seq INTEGER,
      PRIMARY KEY (conversation_id, bot_id)
    );
    CREATE TABLE IF NOT EXISTS bot_messages (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, seq INTEGER NOT NULL,
      sender TEXT NOT NULL, bot_id TEXT, content TEXT NOT NULL,
      status TEXT NOT NULL, request_id TEXT, reply_to_message_id TEXT,
      activity_json TEXT,
      attachments_json TEXT, skills_json TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (conversation_id, seq)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS bot_user_request_once
      ON bot_messages(conversation_id, request_id)
      WHERE sender = 'user' AND request_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS bot_messages_by_conversation
      ON bot_messages(conversation_id, seq DESC);
    CREATE INDEX IF NOT EXISTS bot_messages_by_reply
      ON bot_messages(reply_to_message_id, seq);
    CREATE VIRTUAL TABLE IF NOT EXISTS bot_message_search USING fts5(content, tokenize='trigram');
    CREATE TRIGGER IF NOT EXISTS bot_messages_fts_insert AFTER INSERT ON bot_messages BEGIN
      INSERT INTO bot_message_search(rowid, content) VALUES (new.rowid, new.content);
    END;
    CREATE TRIGGER IF NOT EXISTS bot_messages_fts_update AFTER UPDATE OF content ON bot_messages BEGIN
      DELETE FROM bot_message_search WHERE rowid = old.rowid;
      INSERT INTO bot_message_search(rowid, content) VALUES (new.rowid, new.content);
    END;
    CREATE TRIGGER IF NOT EXISTS bot_messages_fts_delete AFTER DELETE ON bot_messages BEGIN
      DELETE FROM bot_message_search WHERE rowid = old.rowid;
    END;
    CREATE TABLE IF NOT EXISTS bot_threads (
      conversation_id TEXT NOT NULL, bot_id TEXT NOT NULL,
      thread_id TEXT NOT NULL, last_seen_seq INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (conversation_id, bot_id)
    );
    CREATE TABLE IF NOT EXISTS bot_memories (
      id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, content TEXT NOT NULL,
      source_message_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
  `);
  const messageColumnsBeforeMigration = await db.prepare("PRAGMA table_info(bot_messages)").all();
  if (!messageColumnsBeforeMigration.some((column) => column.name === "runtime_json")) {
    await db.exec("ALTER TABLE bot_messages ADD COLUMN runtime_json TEXT");
  }
  if (!messageColumnsBeforeMigration.some((column) => column.name === "attachments_json")) {
    await db.exec("ALTER TABLE bot_messages ADD COLUMN attachments_json TEXT");
  }
  if (!messageColumnsBeforeMigration.some((column) => column.name === "skills_json")) {
    await db.exec("ALTER TABLE bot_messages ADD COLUMN skills_json TEXT");
  }
  const conversationColumns = await db.prepare("PRAGMA table_info(bot_conversations)").all();
  if (!conversationColumns.some((column) => column.name === "preferences_json")) {
    await db.exec(
      "ALTER TABLE bot_conversations ADD COLUMN preferences_json TEXT NOT NULL DEFAULT '{}'",
    );
  }
  for (const [name, type] of [
    ["group_template_id", "TEXT"],
    ["group_template_version", "INTEGER"],
    ["group_request_id", "TEXT"],
    ["group_request_digest", "TEXT"],
    ["group_workspace_identity", "TEXT"],
    ["group_preflight_digest", "TEXT"],
  ]) {
    if (!conversationColumns.some((c) => c.name === name))
      await db.exec(`ALTER TABLE bot_conversations ADD COLUMN ${name} ${type}`);
  }
  await db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS bot_group_create_request_once ON bot_conversations(group_request_id) WHERE group_request_id IS NOT NULL",
  );
  const groupColumns = await db.prepare("PRAGMA table_info(bot_group_members)").all();
  if (!groupColumns.some((c) => c.name === "workspace_segment"))
    await db.exec("ALTER TABLE bot_group_members ADD COLUMN workspace_segment TEXT");
  const threadColumns = await db.prepare("PRAGMA table_info(bot_threads)").all();
  for (const name of ["workspace_path", "workspace_identity"])
    if (!threadColumns.some((c) => c.name === name))
      await db.exec("ALTER TABLE bot_threads ADD COLUMN " + name + " TEXT");
  const botColumnsBeforeMigration = await db.prepare("PRAGMA table_info(bots)").all();
  if (!botColumnsBeforeMigration.some((column) => column.name === "preferred_skills_json")) {
    await db.exec("ALTER TABLE bots ADD COLUMN preferred_skills_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!botColumnsBeforeMigration.some((column) => column.name === "preferred_plugins_json")) {
    await db.exec("ALTER TABLE bots ADD COLUMN preferred_plugins_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!botColumnsBeforeMigration.some((column) => column.name === "archived_at")) {
    await db.exec("ALTER TABLE bots ADD COLUMN archived_at TEXT");
  }
  if (requiresFtsBackfill) {
    await db.exec(`DELETE FROM bot_message_search;
      INSERT INTO bot_message_search(rowid, content)
      SELECT rowid, content FROM bot_messages;`);
  }
  if (path !== ":memory:") await chmod(path, 0o600);
  await db.prepare("UPDATE bot_messages SET status = 'interrupted' WHERE status = 'running'").run();
  const activities = await db
    .prepare("SELECT id, activity_json FROM bot_messages WHERE activity_json IS NOT NULL")
    .all();
  for (const row of activities) {
    const activity = ChatMessageSchema.parse(JSON.parse(String(row.activity_json)));
    if (!activity.details?.approvalId || activity.details.approvalResolved) continue;
    await db.prepare("UPDATE bot_messages SET activity_json = ? WHERE id = ?").run(
      JSON.stringify({
        ...activity,
        details: { ...activity.details, approvalResolved: true, approvalDecision: "cancel" },
        updatedAt: new Date().toISOString(),
      }),
      String(row.id),
    );
  }

  const botColumns = `id, name, color, instructions, model, reasoning_effort AS reasoningEffort,
    service_tier AS serviceTier, runtime_mode AS runtimeMode,
    preferred_skills_json AS preferredSkillsJson,
    preferred_plugins_json AS preferredPluginsJson,
    created_at AS createdAt, updated_at AS updatedAt, deleted_at AS deletedAt, archived_at AS archivedAt`;
  const messageColumns = `id, conversation_id AS conversationId, seq, sender, bot_id AS botId,
    content, status, request_id AS requestId, reply_to_message_id AS replyToMessageId,
    activity_json AS activityJson, runtime_json AS runtimeJson,
    attachments_json AS attachmentsJson, skills_json AS skillsJson, created_at AS createdAt`;
  const joinedMessageColumns = `m.id, m.conversation_id AS conversationId, m.seq,
    m.sender, m.bot_id AS botId, m.content, m.status, m.request_id AS requestId,
    m.reply_to_message_id AS replyToMessageId, m.activity_json AS activityJson,
    m.runtime_json AS runtimeJson, m.attachments_json AS attachmentsJson,
    m.skills_json AS skillsJson,
    m.created_at AS createdAt`;
  const parseMessage = (row: Record<string, unknown>) =>
    BotMessageSchema.parse({
      ...row,
      activity: row.activityJson
        ? ChatMessageSchema.parse(JSON.parse(String(row.activityJson)))
        : undefined,
      runtime: row.runtimeJson
        ? BotMessageRuntimeSchema.parse(JSON.parse(String(row.runtimeJson)))
        : undefined,
      attachments: row.attachmentsJson
        ? PromptAttachmentSummarySchema.array().parse(JSON.parse(String(row.attachmentsJson)))
        : undefined,
      skills: row.skillsJson
        ? PromptSkillSchema.array().parse(JSON.parse(String(row.skillsJson)))
        : undefined,
    });
  const memoryColumns = `id, bot_id AS botId, content, source_message_id AS sourceMessageId,
    (SELECT conversation_id FROM bot_messages WHERE id = source_message_id) AS sourceConversationId,
    (SELECT content FROM bot_messages WHERE id = source_message_id) AS sourceMessageContent,
    created_at AS createdAt, updated_at AS updatedAt`;

  async function getBot(id: string, includeDeleted = false): Promise<Bot | undefined> {
    const row = await db.prepare(`SELECT ${botColumns} FROM bots WHERE id = ?`).get(id);
    const bot = row
      ? BotSchema.parse({
          ...row,
          model: row.model ?? undefined,
          reasoningEffort: row.reasoningEffort ?? undefined,
          serviceTier: row.serviceTier ?? undefined,
          preferredSkills: JSON.parse(String(row.preferredSkillsJson ?? "[]")),
          preferredPlugins: JSON.parse(String(row.preferredPluginsJson ?? "[]")),
        })
      : undefined;
    return bot && (includeDeleted || !bot.deletedAt) ? bot : undefined;
  }

  async function listBots(includeArchived = false): Promise<Bot[]> {
    const rows = await db
      .prepare(
        `SELECT ${botColumns} FROM bots WHERE deleted_at IS NULL AND (? OR archived_at IS NULL) ORDER BY created_at, id`,
      )
      .all(includeArchived ? 1 : 0);
    return rows.map((row) =>
      BotSchema.parse({
        ...row,
        model: row.model ?? undefined,
        reasoningEffort: row.reasoningEffort ?? undefined,
        serviceTier: row.serviceTier ?? undefined,
        preferredSkills: JSON.parse(String(row.preferredSkillsJson ?? "[]")),
        preferredPlugins: JSON.parse(String(row.preferredPluginsJson ?? "[]")),
      }),
    );
  }

  async function createBot(input: BotInput): Promise<Bot> {
    const now = new Date().toISOString();
    const id = randomUUID();
    await db
      .prepare(`INSERT INTO bots
      (id, name, color, instructions, model, reasoning_effort, service_tier, runtime_mode,
       preferred_skills_json, preferred_plugins_json,
       created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        id,
        input.name,
        input.color,
        input.instructions,
        input.model ?? null,
        input.reasoningEffort ?? null,
        input.serviceTier ?? null,
        input.runtimeMode,
        JSON.stringify(input.preferredSkills ?? []),
        JSON.stringify(input.preferredPlugins ?? []),
        now,
        now,
      );
    return (await getBot(id))!;
  }

  async function updateBot(id: string, patch: BotPatch): Promise<Bot | undefined> {
    const current = await getBot(id);
    if (!current) return undefined;
    const next = { ...current, ...patch };
    await db.transaction(async (tx) => {
      await tx
        .prepare(`UPDATE bots SET name = ?, color = ?, instructions = ?, model = ?,
      reasoning_effort = ?, service_tier = ?, runtime_mode = ?,
      preferred_skills_json = ?, preferred_plugins_json = ?, updated_at = ? WHERE id = ?`)
        .run(
          next.name,
          next.color,
          next.instructions,
          next.model ?? null,
          next.reasoningEffort ?? null,
          next.serviceTier ?? null,
          next.runtimeMode,
          JSON.stringify(next.preferredSkills),
          JSON.stringify(next.preferredPlugins),
          new Date().toISOString(),
          id,
        );
      if (next.name !== current.name) {
        await tx
          .prepare(`UPDATE bot_conversations SET name = ?
          WHERE kind = 'direct' AND direct_bot_id = ? AND deleted_at IS NULL`)
          .run(next.name, id);
      }
    })();
    return getBot(id);
  }

  async function setBotArchived(id: string, archive: boolean): Promise<Bot | undefined> {
    const changed = await db.transaction(async (tx) => {
      const current = await tx
        .prepare("SELECT archived_at FROM bots WHERE id = ? AND deleted_at IS NULL")
        .get(id);
      if (!current) return false;
      if (Boolean(current.archived_at) === archive) return true;
      if (archive) {
        await assertWorkflowLightBotUnreferenced(tx, id);
        const group = await tx
          .prepare(`SELECT c.id FROM bot_conversations c
          JOIN bot_group_members m ON m.conversation_id = c.id
          WHERE c.kind = 'group' AND c.deleted_at IS NULL
            AND m.bot_id = ? AND m.left_seq IS NULL LIMIT 1`)
          .get(id);
        if (group) throw new Error("Remove this BOT from active groups before archiving.");
        const running = await tx
          .prepare("SELECT id FROM bot_messages WHERE bot_id = ? AND status = 'running' LIMIT 1")
          .get(id);
        if (running) throw new Error("Wait for running BOT work to finish before archiving.");
      }
      const now = new Date().toISOString();
      await tx
        .prepare("UPDATE bots SET archived_at = ?, updated_at = ? WHERE id = ?")
        .run(archive ? now : null, now, id);
      return true;
    })();
    return changed ? getBot(id) : undefined;
  }

  async function deleteBot(id: string): Promise<boolean> {
    const bot = await getBot(id);
    if (!bot) return false;
    const defaultGroup = await db
      .prepare(`SELECT id FROM bot_conversations
      WHERE kind = 'group' AND default_bot_id = ? AND deleted_at IS NULL LIMIT 1`)
      .get(id);
    if (defaultGroup) throw new Error("Choose another default BOT before deleting this BOT.");
    await db.transaction(async (tx) => {
      await assertWorkflowLightBotUnreferenced(tx, id);
      await tx
        .prepare("UPDATE bots SET deleted_at = ?, updated_at = ? WHERE id = ?")
        .run(new Date().toISOString(), new Date().toISOString(), id);
      await tx
        .prepare(`UPDATE bot_group_members SET left_seq =
        (SELECT last_seq FROM bot_conversations WHERE id = conversation_id)
        WHERE bot_id = ? AND left_seq IS NULL`)
        .run(id);
    })();
    return true;
  }

  async function getConversation(
    id: string,
    includeDeleted = false,
  ): Promise<BotConversation | undefined> {
    const row = await db
      .prepare(`SELECT id, kind, name, workspace_path AS workspacePath,
      direct_bot_id AS botId, default_bot_id AS defaultBotId,
      preferences_json AS preferencesJson, group_template_id AS groupTemplateId, group_template_version AS groupTemplateVersion,group_preflight_digest AS groupPreflightDigest,group_workspace_identity AS groupWorkspaceIdentity,
      created_at AS createdAt, updated_at AS updatedAt, deleted_at AS deletedAt
      FROM bot_conversations WHERE id = ?`)
      .get(id);
    if (!row || (!includeDeleted && row.deletedAt)) return undefined;
    const members =
      row.kind === "direct"
        ? [row.botId]
        : (
            await db
              .prepare(`SELECT bot_id FROM bot_group_members
          WHERE conversation_id = ? AND left_seq IS NULL ORDER BY position`)
              .all(id)
          ).map((member) => member.bot_id);
    const workflow = await db
      .prepare(
        "SELECT a.id AS attemptId,s.id AS stageId,s.run_id AS runId,a.task_id AS taskId,CASE WHEN a.phase='acknowledged' AND a.executor_kind='agent' AND a.thread_id IS NOT NULL AND a.decision IS NULL AND a.superseded_at IS NULL AND r.state='running' AND ((a.task_id IS NULL AND s.current_attempt_id=a.id) OR (t.current_attempt_id=a.id AND t.state='acknowledged')) AND NOT EXISTS(SELECT 1 FROM workflow_light_events e WHERE e.attempt_id=a.id AND e.type='supplement_reserved' AND NOT EXISTS(SELECT 1 FROM workflow_light_events done WHERE done.attempt_id=a.id AND done.type='supplement_accepted' AND json_extract(done.detail_json,'$.requestId')=json_extract(e.detail_json,'$.requestId'))) THEN a.turn_id ELSE NULL END AS supplementTurnId,CASE WHEN a.phase='waiting_collaboration' AND ((a.task_id IS NULL AND s.current_attempt_id=a.id) OR (t.current_attempt_id=a.id AND t.state='waiting_collaboration')) AND s.state='waiting_collaboration' AND r.state='waiting_collaboration' AND a.decision IS NULL AND a.superseded_at IS NULL THEN a.turn_id ELSE NULL END AS collaborationTurnId FROM workflow_light_attempts a JOIN workflow_light_stages s ON a.stage_id=s.id JOIN workflow_light_runs r ON r.id=s.run_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id WHERE a.conversation_id=? UNION ALL SELECT a.id AS attemptId,s.id AS stageId,s.run_id AS runId,a.task_id AS taskId,NULL AS supplementTurnId,NULL AS collaborationTurnId FROM workflow_light_reviews v JOIN workflow_light_attempts a ON a.id=v.attempt_id JOIN workflow_light_stages s ON a.stage_id=s.id WHERE v.conversation_id=?",
      )
      .get(id, id);
    return BotConversationSchema.parse({
      ...row,
      workflow: workflow ?? undefined,
      groupTemplate: row.groupTemplateId
        ? {
            templateId: row.groupTemplateId,
            templateVersion: row.groupTemplateVersion,
            ...(row.groupPreflightDigest ? { preflightDigest: row.groupPreflightDigest } : {}),
            ...(row.groupWorkspaceIdentity
              ? { workspaceIdentity: row.groupWorkspaceIdentity }
              : {}),
          }
        : undefined,
      botIds: members,
      preferences: JSON.parse(String(row.preferencesJson ?? "{}")),
    });
  }

  async function listConversations(): Promise<BotConversation[]> {
    const rows = await db
      .prepare(`SELECT id FROM bot_conversations WHERE deleted_at IS NULL
      ORDER BY updated_at DESC, id DESC`)
      .all();
    return (await Promise.all(rows.map((row) => getConversation(String(row.id))))).filter(
      (value): value is BotConversation => value !== undefined,
    );
  }

  async function createConversation(
    input: ConversationInput,
    reservedId?: string,
  ): Promise<BotConversation> {
    const botIds = input.kind === "direct" ? [input.botId] : input.botIds;
    if (new Set(botIds).size !== botIds.length) throw new Error("BOT members must be unique.");
    for (const botId of botIds) {
      const bot = await getBot(botId);
      if (!bot || bot.archivedAt)
        throw new BotArchivedError(`BOT ${botId} is unavailable or archived.`);
    }
    if (input.kind === "group" && !botIds.includes(input.defaultBotId)) {
      throw new Error("Default BOT must be a group member.");
    }
    const bot = input.kind === "direct" ? (await getBot(input.botId))! : undefined;
    const now = new Date().toISOString();
    const id = reservedId ?? randomUUID();
    await db.transaction(async (tx) => insertConversation(tx, input, id, now, bot?.name))();
    return (await getConversation(id))!;
  }

  async function insertConversation(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    input: ConversationInput,
    id: string,
    now: string,
    botName?: string,
  ) {
    const botIds = input.kind === "direct" ? [input.botId] : input.botIds;
    for (const botId of botIds) {
      if (
        !(await tx
          .prepare(
            "SELECT id FROM bots WHERE id = ? AND deleted_at IS NULL AND archived_at IS NULL",
          )
          .get(botId))
      )
        throw new BotArchivedError(`BOT ${botId} is unavailable or archived.`);
    }
    await tx
      .prepare(`INSERT INTO bot_conversations
        (id, kind, name, workspace_path, direct_bot_id, default_bot_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        id,
        input.kind,
        input.kind === "group" ? input.name : (botName ?? "BOT"),
        input.workspacePath,
        input.kind === "direct" ? input.botId : null,
        input.kind === "group" ? input.defaultBotId : null,
        now,
        now,
      );
    if (input.kind === "group") {
      for (const [position, botId] of botIds.entries()) {
        await tx
          .prepare(`INSERT INTO bot_group_members (conversation_id, bot_id, position)
            VALUES (?, ?, ?)`)
          .run(id, botId, position);
      }
    }
  }
  async function createGroupFromTemplate(input: WorkflowLightRunCreate) {
    if (Object.keys(input.roleBindings ?? {}).length)
      throw new WorkflowLightConflict("Group uses its selected member configuration.");
    const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const id = await db.transaction(async (tx) => {
      const prior = await tx
        .prepare(
          "SELECT id,group_request_digest,deleted_at FROM bot_conversations WHERE group_request_id=?",
        )
        .get(input.requestId);
      if (prior) {
        if (prior.group_request_digest !== hash || prior.deleted_at)
          throw new WorkflowLightConflict(
            "Group creation request conflicts with existing history.",
          );
        return String(prior.id);
      }
      await workflow.verifyPreflight(tx, input, "group");
      const cfg = await workflow.getGroupVersion(tx, input.templateId, input.templateVersion);
      const id = randomUUID();
      await insertConversation(
        tx,
        { kind: "group", name: input.name, workspacePath: input.workspacePath, ...cfg },
        id,
        new Date().toISOString(),
      );
      await tx
        .prepare(
          "UPDATE bot_conversations SET group_template_id=?,group_template_version=?,group_request_id=?,group_request_digest=?,group_workspace_identity=?,group_preflight_digest=? WHERE id=?",
        )
        .run(
          input.templateId,
          input.templateVersion,
          input.requestId,
          hash,
          await workflowWorkspaceIdentity(input.workspacePath),
          input.preflightDigest ?? null,
          id,
        );
      return id;
    })();
    return (await getConversation(id))!;
  }
  async function verifyGroupWorkspace(id: string) {
    const row = await db
      .prepare(
        "SELECT workspace_path,group_workspace_identity FROM bot_conversations WHERE id=? AND group_template_id IS NOT NULL",
      )
      .get(id);
    if (row?.group_workspace_identity)
      await verifyWorkflowWorkspace(
        String(row.workspace_path),
        String(row.group_workspace_identity),
      );
  }
  async function updateConversation(
    id: string,
    patch: {
      name?: string;
      workspacePath?: string;
      botIds?: string[];
      defaultBotId?: string;
    },
  ): Promise<BotConversation | undefined> {
    const current = await getConversation(id);
    if (!current) return undefined;
    if (current.kind === "direct") throw new Error("Direct conversations cannot be edited.");
    if (
      current.groupTemplate &&
      patch.workspacePath !== undefined &&
      patch.workspacePath !== current.workspacePath
    )
      throw new WorkflowLightConflict(
        "Workflow Group workspace is fixed. Create a new instance for a different workspace.",
      );
    const botIds = patch.botIds ?? current.botIds;
    if (new Set(botIds).size !== botIds.length) throw new Error("BOT members must be unique.");
    for (const botId of botIds) {
      const bot = await getBot(botId);
      if (!bot || bot.archivedAt)
        throw new BotArchivedError(`BOT ${botId} is unavailable or archived.`);
    }
    const defaultBotId = patch.defaultBotId ?? current.defaultBotId;
    if (!defaultBotId || !botIds.includes(defaultBotId))
      throw new Error("Default BOT must be a group member.");
    const lastSeq = await lastSequence(id);
    await db.transaction(async (tx) => {
      for (const botId of botIds) {
        if (
          !(await tx
            .prepare(
              "SELECT id FROM bots WHERE id = ? AND deleted_at IS NULL AND archived_at IS NULL",
            )
            .get(botId))
        )
          throw new BotArchivedError(`BOT ${botId} is unavailable or archived.`);
      }
      await tx
        .prepare(`UPDATE bot_conversations SET name = ?, workspace_path = ?,
        default_bot_id = ?, updated_at = ? WHERE id = ?`)
        .run(
          patch.name ?? current.name,
          patch.workspacePath ?? current.workspacePath,
          defaultBotId,
          new Date().toISOString(),
          id,
        );
      for (const [position, botId] of botIds.entries()) {
        await tx
          .prepare(`INSERT INTO bot_group_members (conversation_id, bot_id, position, left_seq)
          VALUES (?, ?, ?, NULL) ON CONFLICT(conversation_id, bot_id)
          DO UPDATE SET position = excluded.position, left_seq = NULL`)
          .run(id, botId, position);
      }
      for (const botId of current.botIds.filter((member) => !botIds.includes(member))) {
        await tx
          .prepare(`UPDATE bot_group_members SET left_seq = ?
          WHERE conversation_id = ? AND bot_id = ?`)
          .run(lastSeq, id, botId);
      }
    })();
    return getConversation(id);
  }

  async function updateConversationPreferences(
    id: string,
    patch: Partial<
      Record<"model" | "reasoningEffort" | "serviceTier" | "runtimeMode", string | null>
    >,
  ): Promise<BotConversation | undefined> {
    const current = await getConversation(id);
    if (!current) return undefined;
    if (current.kind !== "direct")
      throw new Error("Only direct chats have conversation preferences.");
    await db.transaction(async (tx) => {
      const row = await tx
        .prepare(`SELECT preferences_json FROM bot_conversations
        WHERE id = ? AND deleted_at IS NULL`)
        .get(id);
      if (!row) throw new Error("Conversation not found.");
      const preferences = BotConversationSchema.shape.preferences.parse(
        JSON.parse(String(row.preferences_json)),
      );
      for (const [key, value] of Object.entries(patch)) {
        if (value === null && key !== "serviceTier")
          delete preferences[key as keyof typeof preferences];
        else if (value !== undefined) Object.assign(preferences, { [key]: value });
      }
      await tx
        .prepare(`UPDATE bot_conversations SET preferences_json = ?, updated_at = ?
        WHERE id = ?`)
        .run(JSON.stringify(preferences), new Date().toISOString(), id);
    })();
    return getConversation(id);
  }

  async function resetConversationPreferences(id: string) {
    const current = await getConversation(id);
    if (!current) return undefined;
    if (current.kind !== "direct")
      throw new Error("Only direct chats have conversation preferences.");
    await db
      .prepare(`UPDATE bot_conversations SET preferences_json = '{}', updated_at = ?
      WHERE id = ?`)
      .run(new Date().toISOString(), id);
    return getConversation(id);
  }

  async function deleteConversation(id: string): Promise<boolean> {
    if (!(await getConversation(id))) return false;
    await db
      .prepare("UPDATE bot_conversations SET deleted_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id);
    return true;
  }

  async function lastSequence(conversationId: string): Promise<number> {
    const row = await db
      .prepare("SELECT last_seq FROM bot_conversations WHERE id = ?")
      .get(conversationId);
    return Number(row?.last_seq ?? 0);
  }

  async function appendMessage(input: {
    conversationId: string;
    sender: "user" | "bot" | "status";
    botId?: string;
    content: string;
    status?: "completed" | "running" | "failed" | "interrupted";
    requestId?: string;
    replyToMessageId?: string;
    activity?: ChatMessage;
    runtime?: BotMessageRuntime;
  }): Promise<BotMessage> {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    await db.transaction(async (tx) => {
      const next = await tx
        .prepare(`UPDATE bot_conversations SET last_seq = last_seq + 1,
        updated_at = ? WHERE id = ? RETURNING last_seq`)
        .get(createdAt, input.conversationId);
      if (!next) throw new Error("Conversation not found.");
      await tx
        .prepare(`INSERT INTO bot_messages
        (id, conversation_id, seq, sender, bot_id, content, status, request_id,
         reply_to_message_id, activity_json, runtime_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          id,
          input.conversationId,
          Number(next.last_seq),
          input.sender,
          input.botId ?? null,
          input.content,
          input.status ?? "completed",
          input.requestId ?? null,
          input.replyToMessageId ?? null,
          input.activity ? JSON.stringify(ChatMessageSchema.parse(input.activity)) : null,
          input.runtime ? JSON.stringify(BotMessageRuntimeSchema.parse(input.runtime)) : null,
          createdAt,
        );
    })();
    return (await getMessage(id))!;
  }

  async function appendUserWithReplies(input: {
    conversationId: string;
    content: string;
    requestId: string;
    botIds: string[];
    attachments?: PromptAttachment[];
    skills?: PromptSkill[];
  }) {
    const createdAt = new Date().toISOString();
    const userId = randomUUID();
    const replyIds = input.botIds.map(() => randomUUID());
    const created = await db.transaction(async (tx) => {
      const existing = await tx
        .prepare(`SELECT id FROM bot_messages
        WHERE conversation_id = ? AND sender = 'user' AND request_id = ?`)
        .get(input.conversationId, input.requestId);
      if (existing) return { userId: String(existing.id), created: false };
      for (const botId of input.botIds) {
        if (
          !(await tx
            .prepare(
              "SELECT id FROM bots WHERE id = ? AND deleted_at IS NULL AND archived_at IS NULL",
            )
            .get(botId))
        )
          throw new BotArchivedError(`BOT ${botId} is unavailable or archived.`);
      }
      const total = 1 + input.botIds.length;
      const latest = await tx
        .prepare(`UPDATE bot_conversations
        SET last_seq = last_seq + ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL
        RETURNING last_seq`)
        .get(total, createdAt, input.conversationId);
      if (!latest) throw new Error("Conversation not found.");
      const firstSeq = Number(latest.last_seq) - total + 1;
      await tx
        .prepare(`INSERT INTO bot_messages
        (id, conversation_id, seq, sender, bot_id, content, status, request_id,
         reply_to_message_id, attachments_json, skills_json, created_at)
         VALUES (?, ?, ?, 'user', NULL, ?, 'completed', ?, NULL, ?, ?, ?)`)
        .run(
          userId,
          input.conversationId,
          firstSeq,
          input.content,
          input.requestId,
          input.attachments?.length
            ? JSON.stringify(PromptAttachmentSummarySchema.array().parse(input.attachments))
            : null,
          input.skills?.length
            ? JSON.stringify(PromptSkillSchema.array().parse(input.skills))
            : null,
          createdAt,
        );
      for (const [index, botId] of input.botIds.entries()) {
        await tx
          .prepare(`INSERT INTO bot_messages
          (id, conversation_id, seq, sender, bot_id, content, status, request_id,
           reply_to_message_id, created_at)
          VALUES (?, ?, ?, 'bot', ?, '', 'running', NULL, ?, ?)`)
          .run(
            replyIds[index]!,
            input.conversationId,
            firstSeq + index + 1,
            botId,
            userId,
            createdAt,
          );
      }
      return { userId, created: true };
    })();
    const message = (await getMessage(created.userId))!;
    return { message, replies: await listReplies(message.id), created: created.created };
  }

  async function completeMessage(
    id: string,
    content: string,
    status: "completed" | "failed" | "interrupted",
  ) {
    await db
      .prepare("UPDATE bot_messages SET content = ?, status = ? WHERE id = ?")
      .run(content, status, id);
    return getMessage(id);
  }

  async function setMessageRuntime(id: string, runtime: BotMessageRuntime) {
    await db
      .prepare("UPDATE bot_messages SET runtime_json = ? WHERE id = ? AND status = 'running'")
      .run(JSON.stringify(BotMessageRuntimeSchema.parse(runtime)), id);
    return getMessage(id);
  }

  async function resolveActivity(
    id: string,
    decision: string,
    answerGroups?: string[][],
    answerKinds?: string[],
  ) {
    const message = await getMessage(id);
    if (!message?.activity) return undefined;
    const activity = {
      ...message.activity,
      details: {
        ...message.activity.details,
        approvalResolved: true,
        approvalDecision: decision,
        ...(answerGroups && (decision === "approve" || decision === "approve-for-session")
          ? {
              approvalAnswers: answerGroups,
              ...(answerKinds ? { approvalAnswerKinds: answerKinds } : {}),
            }
          : {}),
      },
      updatedAt: new Date().toISOString(),
    };
    await db
      .prepare("UPDATE bot_messages SET activity_json = ? WHERE id = ?")
      .run(JSON.stringify(ChatMessageSchema.parse(activity)), id);
    return getMessage(id);
  }

  async function getMessage(id: string): Promise<BotMessage | undefined> {
    const row = await db.prepare(`SELECT ${messageColumns} FROM bot_messages WHERE id = ?`).get(id);
    return row ? parseMessage(row) : undefined;
  }

  async function getMessageByRequestId(conversationId: string, requestId: string) {
    const row = await db
      .prepare(`SELECT ${messageColumns} FROM bot_messages
      WHERE conversation_id = ? AND request_id = ? AND sender = 'user'`)
      .get(conversationId, requestId);
    return row ? parseMessage(row) : undefined;
  }

  async function listMessages(conversationId: string, cursor?: number, limit = 50) {
    const rows = await db
      .prepare(`SELECT ${messageColumns} FROM bot_messages
      WHERE conversation_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?`)
      .all(conversationId, cursor ?? Number.MAX_SAFE_INTEGER, limit + 1);
    const more = rows.length > limit;
    const messages = rows.slice(0, limit).map((row) => parseMessage(row));
    const nextCursor = more ? String(messages.at(-1)!.seq) : null;
    if (cursor === undefined && more) {
      const active = await db
        .prepare(`SELECT ${messageColumns} FROM bot_messages
        WHERE conversation_id=? AND status='running' AND sender='bot' AND seq<? ORDER BY seq DESC`)
        .all(conversationId, messages.at(-1)!.seq);
      messages.push(...active.map(parseMessage));
    }
    return { messages, nextCursor };
  }

  async function listMessagesAfter(conversationId: string, afterSeq: number, untilSeq: number) {
    const rows = await db
      .prepare(`SELECT ${messageColumns} FROM bot_messages
      WHERE conversation_id = ? AND seq > ? AND seq <= ? ORDER BY seq`)
      .all(conversationId, afterSeq, untilSeq);
    return rows.map((row) => parseMessage(row));
  }

  async function listReplies(messageId: string): Promise<BotMessage[]> {
    const rows = await db
      .prepare(`SELECT ${messageColumns} FROM bot_messages
      WHERE reply_to_message_id = ? AND coalesce(json_extract(runtime_json,'$.timelineParentId'),'') = '' ORDER BY seq`)
      .all(messageId);
    return rows.map((row) => parseMessage(row));
  }

  async function searchHistory(botId: string, query: string, cursor?: number, limit = 30) {
    if (!(await getBot(botId, true))) return { hits: [], nextCursor: null };
    const useFts = [...query].length >= 3;
    const phrase = `"${query.replaceAll('"', '""')}"`;
    const rows = await db
      .prepare(`SELECT m.rowid AS cursor, ${joinedMessageColumns},
      c.id AS historyConversationId
      FROM bot_messages m
      JOIN bot_conversations c ON c.id = m.conversation_id
      LEFT JOIN bot_group_members gm ON gm.conversation_id = c.id AND gm.bot_id = ?
      ${useFts ? "JOIN bot_message_search f ON f.rowid = m.rowid" : ""}
      WHERE ((c.kind = 'direct' AND c.direct_bot_id = ?)
        OR (c.kind = 'group' AND gm.bot_id IS NOT NULL
          AND (gm.left_seq IS NULL OR m.seq <= gm.left_seq)))
        AND m.rowid < ?
        AND NOT (m.status='completed' AND coalesce(json_extract(m.runtime_json,'$.timelineProjected'),0)=1)
        ${
          useFts
            ? "AND f.content MATCH ? AND instr(lower(m.content), lower(?)) > 0"
            : "AND (? = '' OR instr(lower(m.content), lower(?)) > 0)"
        }
      ORDER BY m.rowid DESC LIMIT ?`)
      .all(
        botId,
        botId,
        cursor ?? Number.MAX_SAFE_INTEGER,
        useFts ? phrase : query,
        query,
        limit + 1,
      );
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    const hits = await Promise.all(
      page.map(async (row) => ({
        message: parseMessage(row),
        conversation: (await getConversation(String(row.historyConversationId), true))!,
      })),
    );
    return { hits, nextCursor: more ? String(page.at(-1)!.cursor) : null };
  }

  async function readHistory(botId: string, conversationId: string, cursor?: number, limit = 50) {
    const rows = await db
      .prepare(`SELECT ${joinedMessageColumns} FROM bot_messages m
      JOIN bot_conversations c ON c.id = m.conversation_id
      LEFT JOIN bot_group_members gm ON gm.conversation_id = c.id AND gm.bot_id = ?
      WHERE c.id = ? AND m.seq < ? AND NOT (m.status='completed' AND coalesce(json_extract(m.runtime_json,'$.timelineProjected'),0)=1) AND ((c.kind = 'direct' AND c.direct_bot_id = ?)
        OR (c.kind = 'group' AND gm.bot_id IS NOT NULL
          AND (gm.left_seq IS NULL OR m.seq <= gm.left_seq)))
      ORDER BY m.seq DESC LIMIT ?`)
      .all(botId, conversationId, cursor ?? Number.MAX_SAFE_INTEGER, botId, limit + 1);
    const messages = rows.slice(0, limit).map((row) => parseMessage(row));
    return { messages, nextCursor: rows.length > limit ? String(messages.at(-1)!.seq) : null };
  }

  async function canSeeMessage(botId: string, messageId: string) {
    const row = await db
      .prepare(`SELECT m.id FROM bot_messages m
      JOIN bot_conversations c ON c.id = m.conversation_id
      LEFT JOIN bot_group_members gm ON gm.conversation_id = c.id AND gm.bot_id = ?
      WHERE m.id = ? AND ((c.kind = 'direct' AND c.direct_bot_id = ?)
        OR (c.kind = 'group' AND gm.bot_id IS NOT NULL
          AND (gm.left_seq IS NULL OR m.seq <= gm.left_seq)))`)
      .get(botId, messageId, botId);
    return Boolean(row);
  }

  async function listSessionBindings() {
    const rows = await db
      .prepare(`
      WITH bindings AS (
        SELECT c.id conversation_id,c.direct_bot_id bot_id,t.thread_id,c.kind,c.name,c.workspace_path,c.created_at,c.updated_at,t.workspace_path AS session_workspace_path
          FROM bot_conversations c LEFT JOIN bot_threads t ON t.conversation_id=c.id AND t.bot_id=c.direct_bot_id
          WHERE c.kind='direct' AND c.deleted_at IS NULL
        UNION ALL
        SELECT c.id,t.bot_id,t.thread_id,c.kind,c.name,c.workspace_path,c.created_at,c.updated_at,t.workspace_path AS session_workspace_path
          FROM bot_conversations c JOIN bot_threads t ON t.conversation_id=c.id
          WHERE c.kind='group' AND c.deleted_at IS NULL
      )
      SELECT x.conversation_id AS conversationId,x.bot_id AS botId,b.name AS botName,x.thread_id AS threadId,x.kind,
        CASE WHEN x.kind='group' OR a.id IS NOT NULL THEN 'workflow' ELSE 'bot' END AS origin,
        CASE WHEN x.kind='group' THEN x.conversation_id ELSE r.id END AS ownerId,
        CASE WHEN x.kind='group' THEN x.name ELSE r.name END AS ownerName,
        CASE WHEN review.id IS NOT NULL THEN json_extract(s.definition_json,'$.name')||' · Reviewer' ELSE json_extract(s.definition_json,'$.name') END AS stageName,
        task.task_key AS taskKey,json_extract(task.definition_json,'$.name') AS taskName,
        CASE
          WHEN a.superseded_at IS NOT NULL THEN 'superseded'
          WHEN review.id IS NOT NULL AND review.decision='pass' THEN 'review_passed'
          WHEN review.id IS NOT NULL AND review.decision='fail' THEN 'review_failed'
          WHEN review.id IS NOT NULL THEN NULL
          WHEN a.decision='approve' THEN 'approved'
          WHEN a.decision='reject' THEN 'rejected'
          ELSE NULL END AS gateDecision,
        COALESCE(x.session_workspace_path,x.workspace_path) AS workspacePath,
        CASE WHEN x.kind='group' THEN x.workspace_path WHEN a.id IS NOT NULL THEN r.workspace_path ELSE x.workspace_path END AS projectPath,
        x.created_at AS createdAt,x.updated_at AS updatedAt,
        CASE WHEN EXISTS(SELECT 1 FROM bot_messages m WHERE m.conversation_id=x.conversation_id AND m.bot_id=x.bot_id AND m.status='running') THEN 'running' ELSE 'idle' END AS state,
        (SELECT substr(m.content,1,300) FROM bot_messages m WHERE m.conversation_id=x.conversation_id AND (m.bot_id=x.bot_id OR (x.kind='direct' AND m.sender='user')) AND m.sender IN ('user','bot') ORDER BY m.seq DESC LIMIT 1) AS preview
      FROM bindings x JOIN bots b ON b.id=x.bot_id
      LEFT JOIN workflow_light_reviews review ON review.conversation_id=x.conversation_id
      LEFT JOIN workflow_light_attempts a ON a.conversation_id=x.conversation_id OR a.id=review.attempt_id
      LEFT JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_runs r ON r.id=s.run_id
      LEFT JOIN workflow_light_task_runs task ON task.id=a.task_id
      ORDER BY x.updated_at DESC,x.conversation_id,x.bot_id
    `)
      .all();
    return BotSessionBindingSchema.array().parse(rows);
  }
  async function listThreadIds() {
    const rows = await db
      .prepare(`
      SELECT thread_id FROM bot_threads WHERE thread_id IS NOT NULL
      UNION SELECT thread_id FROM workflow_light_attempts WHERE thread_id IS NOT NULL
      UNION SELECT thread_id FROM workflow_light_reviews WHERE thread_id IS NOT NULL
    `)
      .all();
    return new Set(rows.map((row) => String(row.thread_id)));
  }

  async function groupMemberWorkspaceSegment(conversationId: string, botId: string, name: string) {
    const segment = (name.replace(/[^\p{L}\p{N}._-]/gu, "_").slice(0, 40) || "BOT") + "--" + botId;
    const row = await db
      .prepare(
        "UPDATE bot_group_members SET workspace_segment=COALESCE(workspace_segment,?) WHERE conversation_id=? AND bot_id=? AND left_seq IS NULL RETURNING workspace_segment",
      )
      .get(segment, conversationId, botId);
    if (!row) throw new WorkflowLightConflict("Group member workspace owner is unavailable.");
    return String(row.workspace_segment);
  }
  async function getThread(conversationId: string, botId: string) {
    const row = await db
      .prepare(`SELECT thread_id AS threadId, last_seen_seq AS lastSeenSeq,workspace_path AS workspacePath,workspace_identity AS workspaceIdentity
      FROM bot_threads WHERE conversation_id = ? AND bot_id = ?`)
      .get(conversationId, botId);
    return row
      ? {
          threadId: String(row.threadId),
          lastSeenSeq: Number(row.lastSeenSeq),
          ...(row.workspacePath && row.workspaceIdentity
            ? {
                workspacePath: String(row.workspacePath),
                workspaceIdentity: String(row.workspaceIdentity),
              }
            : {}),
        }
      : undefined;
  }

  async function getLatestThreadRuntime(conversationId: string, botId: string, threadId: string) {
    const row = await db
      .prepare(`SELECT runtime_json FROM bot_messages
      WHERE conversation_id = ? AND sender = 'bot' AND bot_id = ?
        AND runtime_json IS NOT NULL
        AND json_extract(runtime_json, '$.threadId') = ?
      ORDER BY seq DESC LIMIT 1`)
      .get(conversationId, botId, threadId);
    return row ? BotMessageRuntimeSchema.parse(JSON.parse(String(row.runtime_json))) : undefined;
  }

  async function resetThread(conversationId: string, botId: string) {
    await db
      .prepare("DELETE FROM bot_threads WHERE conversation_id = ? AND bot_id = ?")
      .run(conversationId, botId);
  }

  async function setThread(
    conversationId: string,
    botId: string,
    threadId: string,
    lastSeenSeq: number,
    workspace?: { workspacePath: string; workspaceIdentity: string },
  ) {
    await db
      .prepare(`INSERT INTO bot_threads (conversation_id, bot_id, thread_id, last_seen_seq,workspace_path,workspace_identity)
      VALUES (?, ?, ?, ?,?,?) ON CONFLICT(conversation_id, bot_id)
      DO UPDATE SET workspace_path=COALESCE(excluded.workspace_path,CASE WHEN bot_threads.thread_id=excluded.thread_id THEN bot_threads.workspace_path ELSE NULL END),workspace_identity=COALESCE(excluded.workspace_identity,CASE WHEN bot_threads.thread_id=excluded.thread_id THEN bot_threads.workspace_identity ELSE NULL END),thread_id = excluded.thread_id, last_seen_seq = excluded.last_seen_seq`)
      .run(
        conversationId,
        botId,
        threadId,
        lastSeenSeq,
        workspace?.workspacePath ?? null,
        workspace?.workspaceIdentity ?? null,
      );
  }

  async function listMemories(botId: string): Promise<BotMemory[]> {
    const rows = await db
      .prepare(`SELECT ${memoryColumns} FROM bot_memories
      WHERE bot_id = ? ORDER BY created_at, id`)
      .all(botId);
    return rows.map((row) => BotMemorySchema.parse(row));
  }

  async function createMemory(
    botId: string,
    content: string,
    sourceMessageId?: string,
  ): Promise<BotMemory> {
    const id = randomUUID();
    const now = new Date().toISOString();
    await db
      .prepare(`INSERT INTO bot_memories
      (id, bot_id, content, source_message_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .run(id, botId, content, sourceMessageId ?? null, now, now);
    return (await getMemory(botId, id))!;
  }

  async function getMemory(botId: string, memoryId: string): Promise<BotMemory | undefined> {
    const row = await db
      .prepare(`SELECT ${memoryColumns} FROM bot_memories
      WHERE id = ? AND bot_id = ?`)
      .get(memoryId, botId);
    return row ? BotMemorySchema.parse(row) : undefined;
  }

  async function updateMemory(botId: string, memoryId: string, content: string) {
    await db
      .prepare(`UPDATE bot_memories SET content = ?, updated_at = ?
      WHERE id = ? AND bot_id = ?`)
      .run(content, new Date().toISOString(), memoryId, botId);
    return getMemory(botId, memoryId);
  }

  async function deleteMemory(botId: string, memoryId: string) {
    const result = await db
      .prepare("DELETE FROM bot_memories WHERE id = ? AND bot_id = ?")
      .run(memoryId, botId);
    return Number(result.rowsAffected) > 0;
  }

  const workflow = await createWorkflowLightStore(db);
  return {
    workflow,
    appendMessage,
    appendUserWithReplies,
    canSeeMessage,
    completeMessage,
    createBot,
    createConversation,
    createGroupFromTemplate,
    verifyGroupWorkspace,
    createMemory,
    deleteBot,
    setBotArchived,
    deleteConversation,
    deleteMemory,
    getBot,
    getConversation,
    getMemory,
    getMessage,
    getMessageByRequestId,
    getLatestThreadRuntime,
    getThread,
    groupMemberWorkspaceSegment,
    lastSequence,
    listBots,
    listConversations,
    listMemories,
    listMessages,
    listThreadIds,
    listSessionBindings,
    listMessagesAfter,
    listReplies,
    readHistory,
    resetConversationPreferences,
    resetThread,
    resolveActivity,
    searchHistory,
    setMessageRuntime,
    setThread,
    updateBot,
    updateConversation,
    updateConversationPreferences,
    updateMemory,
  };
}
