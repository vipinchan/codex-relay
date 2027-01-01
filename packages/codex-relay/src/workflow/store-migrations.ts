import type { DB } from "./store-support.js";

// Schema upgrades and deterministic restart recovery run before repositories are exposed.
export async function initializeWorkflowStore(db: DB) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS workflow_light_templates (
      id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_digest TEXT NOT NULL,
      name TEXT NOT NULL, stages_json TEXT NOT NULL, revision INTEGER NOT NULL, published_version INTEGER, archived_at TEXT
    );
    CREATE TABLE IF NOT EXISTS workflow_light_template_versions (
      template_id TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL, stages_json TEXT NOT NULL,
      draft_revision INTEGER NOT NULL, PRIMARY KEY(template_id,version)
    );
    CREATE TABLE IF NOT EXISTS workflow_light_runs (
      id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_digest TEXT NOT NULL,
      template_id TEXT NOT NULL, template_version INTEGER NOT NULL,
      name TEXT NOT NULL, workspace_path TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL, last_notified_revision INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS workflow_light_stages (
      id TEXT PRIMARY KEY, run_id TEXT NOT NULL, position INTEGER NOT NULL, definition_json TEXT NOT NULL,
      state TEXT NOT NULL, conversation_id TEXT, bot_snapshot_json TEXT, current_attempt_id TEXT, UNIQUE(run_id,position)
    );
    CREATE TABLE IF NOT EXISTS workflow_light_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,run_id TEXT NOT NULL,revision INTEGER NOT NULL,type TEXT NOT NULL,
      from_state TEXT,to_state TEXT,stage_id TEXT,attempt_id TEXT,detail_json TEXT,created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS workflow_light_events_run_id ON workflow_light_events(run_id,id);
    CREATE TRIGGER IF NOT EXISTS workflow_light_event_on_run_create AFTER INSERT ON workflow_light_runs
      BEGIN INSERT INTO workflow_light_events(run_id,revision,type,to_state,created_at) VALUES(NEW.id,NEW.revision,'created',NEW.state,strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;
    CREATE TRIGGER IF NOT EXISTS workflow_light_event_on_run_revision AFTER UPDATE ON workflow_light_runs
      WHEN OLD.revision<>NEW.revision OR OLD.state<>NEW.state
      BEGIN INSERT INTO workflow_light_events(run_id,revision,type,from_state,to_state,created_at) VALUES(NEW.id,NEW.revision,'state',OLD.state,NEW.state,strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;
    CREATE TABLE IF NOT EXISTS workflow_light_task_runs (
      id TEXT PRIMARY KEY, stage_id TEXT NOT NULL, task_key TEXT NOT NULL COLLATE NOCASE, position INTEGER NOT NULL,
      definition_json TEXT NOT NULL, state TEXT NOT NULL, current_attempt_id TEXT, superseded_at TEXT,
      UNIQUE(stage_id,task_key), UNIQUE(stage_id,position)
    );
    CREATE TABLE IF NOT EXISTS workflow_light_reviews (
      id TEXT PRIMARY KEY,attempt_id TEXT NOT NULL UNIQUE,bot_id TEXT NOT NULL,conversation_id TEXT NOT NULL UNIQUE,target_digest TEXT NOT NULL,
      phase TEXT NOT NULL,reply_id TEXT,thread_id TEXT,turn_id TEXT,decision TEXT,reason TEXT,text TEXT,recovery_run_state TEXT
    );
    CREATE TABLE IF NOT EXISTS workflow_light_attempts (
      id TEXT PRIMARY KEY, stage_id TEXT NOT NULL, ordinal INTEGER NOT NULL,
      conversation_id TEXT UNIQUE, phase TEXT NOT NULL,
      reply_id TEXT,thread_id TEXT,turn_id TEXT,result_text TEXT,result_digest TEXT,
      decision TEXT,reason TEXT,decision_revision INTEGER,decision_reason TEXT,UNIQUE(stage_id,ordinal)
    );
  `);
  const runCols = await db.prepare("PRAGMA table_info(workflow_light_runs)").all();
  if (!runCols.some((c) => c.name === "workspace_identity"))
    await db.exec("ALTER TABLE workflow_light_runs ADD COLUMN workspace_identity TEXT");
  for (const column of [
    "preflight_digest",
    "role_bindings_json",
    "description",
    "archived_at",
    "material_refs_json",
    "data_classification",
  ])
    if (!runCols.some((c) => c.name === column))
      await db.exec(`ALTER TABLE workflow_light_runs ADD COLUMN ${column} TEXT`);
  if (!runCols.some((c) => c.name === "last_notified_revision"))
    await db.exec(
      "ALTER TABLE workflow_light_runs ADD COLUMN last_notified_revision INTEGER NOT NULL DEFAULT 0",
    );
  const cols = await db.prepare("PRAGMA table_info(workflow_light_templates)").all();
  if (!cols.some((c) => c.name === "description"))
    await db.exec("ALTER TABLE workflow_light_templates ADD COLUMN description TEXT");
  if (!cols.some((col) => col.name === "deleted_at"))
    await db.exec("ALTER TABLE workflow_light_templates ADD COLUMN deleted_at TEXT");
  if (!cols.some((col) => col.name === "archived_at"))
    await db.exec("ALTER TABLE workflow_light_templates ADD COLUMN archived_at TEXT");
  if (!cols.some((c) => c.name === "kind"))
    await db.exec(
      "ALTER TABLE workflow_light_templates ADD COLUMN kind TEXT NOT NULL DEFAULT 'pipeline'",
    );
  if (!cols.some((c) => c.name === "group_json"))
    await db.exec("ALTER TABLE workflow_light_templates ADD COLUMN group_json TEXT");
  const versionCols = await db.prepare("PRAGMA table_info(workflow_light_template_versions)").all();
  if (!versionCols.some((c) => c.name === "description"))
    await db.exec("ALTER TABLE workflow_light_template_versions ADD COLUMN description TEXT");
  if (!versionCols.some((c) => c.name === "group_json"))
    await db.exec("ALTER TABLE workflow_light_template_versions ADD COLUMN group_json TEXT");
  const stageCols = await db.prepare("PRAGMA table_info(workflow_light_stages)").all();
  for (const column of [
    "bot_snapshot_json",
    "current_attempt_id",
    "reviewer_snapshot_json",
    "revision_note",
  ])
    if (!stageCols.some((c) => c.name === column))
      await db.exec(`ALTER TABLE workflow_light_stages ADD COLUMN ${column} TEXT`);
  for (const column of [
    "fanout_manifest_digest",
    "fanout_source_attempt_id",
    "fanout_manifest_path",
    "fanout_limit",
    "block_reason",
  ])
    if (!stageCols.some((c) => c.name === column))
      await db.exec(`ALTER TABLE workflow_light_stages ADD COLUMN ${column} TEXT`);
  const taskCols = await db.prepare("PRAGMA table_info(workflow_light_task_runs)").all();
  if (!taskCols.some((c) => c.name === "superseded_at"))
    await db.exec("ALTER TABLE workflow_light_task_runs ADD COLUMN superseded_at TEXT");
  const attemptCols = await db.prepare("PRAGMA table_info(workflow_light_attempts)").all();
  for (const [column, type] of [
    ["decision_revision", "INTEGER"],
    ["decision_reason", "TEXT"],
    ["recovery_run_state", "TEXT"],
    ["artifacts_json", "TEXT"],
    ["executor_kind", "TEXT NOT NULL DEFAULT 'agent'"],
    ["process_id", "TEXT"],
    ["exit_code", "INTEGER"],
    ["stderr", "TEXT"],
    ["machine_evidence_json", "TEXT"],
    ["superseded_at", "TEXT"],
    ["superseded_reason", "TEXT"],
    ["task_id", "TEXT"],
    ["script_contract_id", "TEXT"],
  ])
    if (!attemptCols.some((c) => c.name === column))
      await db.exec(`ALTER TABLE workflow_light_attempts ADD COLUMN ${column} ${type}`);
  // Retain prior stage/attempt IDs; non-Agent attempts do not create conversations.
  if (attemptCols.some((c) => c.name === "conversation_id" && Number(c.notnull) === 1)) {
    await db.transaction(async (tx) => {
      for (const sql of `CREATE TABLE workflow_light_attempts_nullable (
        id TEXT PRIMARY KEY,stage_id TEXT NOT NULL,ordinal INTEGER NOT NULL,conversation_id TEXT UNIQUE,phase TEXT NOT NULL,
        reply_id TEXT,thread_id TEXT,turn_id TEXT,result_text TEXT,result_digest TEXT,decision TEXT,reason TEXT,decision_revision INTEGER,decision_reason TEXT,recovery_run_state TEXT,artifacts_json TEXT,
        executor_kind TEXT NOT NULL DEFAULT 'agent',process_id TEXT,exit_code INTEGER,stderr TEXT,machine_evidence_json TEXT,superseded_at TEXT,superseded_reason TEXT,task_id TEXT,script_contract_id TEXT,UNIQUE(stage_id,ordinal));
        INSERT INTO workflow_light_attempts_nullable SELECT id,stage_id,ordinal,conversation_id,phase,reply_id,thread_id,turn_id,result_text,result_digest,decision,reason,decision_revision,decision_reason,recovery_run_state,artifacts_json,executor_kind,process_id,exit_code,stderr,machine_evidence_json,superseded_at,superseded_reason,task_id,script_contract_id FROM workflow_light_attempts;
        DROP TABLE workflow_light_attempts;
        ALTER TABLE workflow_light_attempts_nullable RENAME TO workflow_light_attempts;`
        .split(";")
        .map((x) => x.trim())
        .filter(Boolean))
        await tx.prepare(sql).run();
    })();
  }
  if (
    !(await db.prepare("PRAGMA table_info(workflow_light_attempts)").all()).some(
      (c) => c.name === "history_conversation_id",
    )
  )
    await db.exec("ALTER TABLE workflow_light_attempts ADD COLUMN history_conversation_id TEXT");
  // Existing BOT startup interrupts running rows. Do not re-submit any pending invocation on restart.
  await db.transaction(async (tx) => {
    const pending = await tx
      .prepare(
        "SELECT a.id,a.task_id,s.id AS stage_id,s.run_id,r.state AS run_state FROM workflow_light_attempts a JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE a.phase IN ('reserved','sent_unknown','acknowledged') AND ((a.task_id IS NULL AND s.current_attempt_id=a.id) OR t.current_attempt_id=a.id)",
      )
      .all();
    for (const row of pending) {
      await tx
        .prepare(
          "UPDATE workflow_light_attempts SET phase='blocked',recovery_run_state=?,reason='Relay restarted; submission requires reconciliation' WHERE id=?",
        )
        .run(row.task_id && row.run_state === "blocked" ? "running" : row.run_state, row.id);
      if (row.task_id)
        await tx
          .prepare("UPDATE workflow_light_task_runs SET state='blocked' WHERE id=?")
          .run(row.task_id);
      await tx
        .prepare("UPDATE workflow_light_stages SET state='blocked' WHERE id=?")
        .run(row.stage_id);
      await tx
        .prepare(
          "UPDATE workflow_light_runs SET state='blocked',revision=revision+1 WHERE id=? AND state IN ('running','pause_requested','cancel_requested')",
        )
        .run(row.run_id);
    }
  })();
  await db.transaction(async (tx) => {
    const rows = await tx
      .prepare(
        "SELECT v.id,a.task_id,s.id stage_id,r.id run_id,r.state run_state FROM workflow_light_reviews v JOIN workflow_light_attempts a ON a.id=v.attempt_id JOIN workflow_light_stages s ON s.id=a.stage_id LEFT JOIN workflow_light_task_runs t ON t.id=a.task_id AND t.stage_id=s.id JOIN workflow_light_runs r ON r.id=s.run_id WHERE v.phase IN ('reserved','sent_unknown','acknowledged') AND ((a.task_id IS NULL AND s.current_attempt_id=a.id) OR t.current_attempt_id=a.id)",
      )
      .all();
    for (const row of rows) {
      await tx
        .prepare(
          "UPDATE workflow_light_reviews SET phase='blocked',reason='Reviewer submission requires reconciliation',recovery_run_state=? WHERE id=?",
        )
        .run(row.task_id && row.run_state === "blocked" ? "running" : row.run_state, row.id);
      if (row.task_id)
        await tx
          .prepare("UPDATE workflow_light_task_runs SET state='blocked' WHERE id=?")
          .run(row.task_id);
      await tx
        .prepare("UPDATE workflow_light_stages SET state='blocked' WHERE id=?")
        .run(row.stage_id);
      await tx
        .prepare("UPDATE workflow_light_runs SET state='blocked',revision=revision+1 WHERE id=?")
        .run(row.run_id);
    }
  })();
}
