import { expect, it } from "vitest";
import { createBotStore } from "../src/bot-store.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
it("reopens a copied legacy linear workflow database without changing approved attempt/session/turn IDs", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-fanout-migration-"));
  const path = join(root, "legacy.sqlite");
  try {
    const store = await createBotStore(path),
      w = store.workflow;
    const bot = await store.createBot({
      name: "Worker",
      instructions: "",
      color: "#123456",
      runtimeMode: "default",
    });
    const t = await w.createTemplate({
      requestId: "t",
      name: "Old",
      stages: [{ name: "Old stage", botId: bot.id, instructions: "Old", requireApproval: true }],
    });
    await w.publishTemplate(t.id, t.revision);
    let r = await w.createRun({
      requestId: "r",
      templateId: t.id,
      templateVersion: 1,
      name: "r",
      workspacePath: root,
    });
    const a = (await w.startRun(r.id, r.revision))!;
    const c = await store.createConversation(
      { kind: "direct", botId: bot.id, workspacePath: root },
      a.conversationId,
    );
    const m = await store.appendUserWithReplies({
      conversationId: c.id,
      content: a.prompt,
      requestId: a.id,
      botIds: [bot.id],
    });
    await w.attachReply(a.id, c.id, m.replies[0]!.id);
    await w.markSending(a.id, "old-thread");
    await w.markStarted(a.id, "old-thread", "old-turn");
    await store.completeMessage(m.replies[0]!.id, "old-result", "completed");
    await w.finishAttempt(a.id, "old-thread", "old-turn", "completed");
    r = (await w.getRun(r.id))!;
    await w.decide(r.id, {
      expectedRevision: r.revision,
      attemptId: a.id,
      resultDigest: r.stages[0]!.attempt!.resultDigest!,
      decision: "approve",
    });
    const original = (await w.getRun(r.id))!;
    // Synthetic legacy schema snapshot (not the user's database). No personal conversation or auth data.
    const db = new DatabaseSync(path);
    db.exec(`BEGIN;
   CREATE TABLE workflow_light_attempts_legacy(
     id TEXT PRIMARY KEY,stage_id TEXT NOT NULL,ordinal INTEGER NOT NULL,conversation_id TEXT NOT NULL UNIQUE,phase TEXT NOT NULL,
     reply_id TEXT,thread_id TEXT,turn_id TEXT,result_text TEXT,result_digest TEXT,decision TEXT,reason TEXT,
     decision_revision INTEGER,decision_reason TEXT,recovery_run_state TEXT,artifacts_json TEXT,UNIQUE(stage_id,ordinal));
   INSERT INTO workflow_light_attempts_legacy SELECT id,stage_id,ordinal,conversation_id,phase,reply_id,thread_id,turn_id,result_text,result_digest,decision,reason,decision_revision,decision_reason,recovery_run_state,artifacts_json FROM workflow_light_attempts;
   DROP TABLE workflow_light_attempts;ALTER TABLE workflow_light_attempts_legacy RENAME TO workflow_light_attempts;
   DROP TABLE workflow_light_task_runs;
   COMMIT;`);
    db.close();
    const reopened = await createBotStore(path),
      current = (await reopened.workflow.getRun(r.id))!;
    expect(current).toMatchObject({
      id: original.id,
      state: "completed",
      revision: original.revision,
      stages: [
        {
          id: original.stages[0]!.id,
          conversationId: c.id,
          attempt: {
            id: a.id,
            threadId: "old-thread",
            turnId: "old-turn",
            resultText: "old-result",
            decision: "approve",
          },
        },
      ],
    });
    expect(await reopened.workflow.listExecutionSlots(current.stages[0]!.id)).toMatchObject([
      { key: "default", attemptId: a.id, state: "accepted" },
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("recovers a persisted fan-out native receipt after an actual isolated child process exits, without claiming another task", async () => {
  const { execFileSync } = await import("node:child_process");
  const { writeFile } = await import("node:fs/promises");
  const root = await mkdtemp(join(tmpdir(), "relay-fanout-restart-"));
  const dbPath = join(root, "run.sqlite");
  try {
    const child = join(root, "child.mjs");
    const storeUrl = new URL("../src/bot-store.ts", import.meta.url).href;
    const artifactUrl = new URL("../src/workflow-light-artifacts.ts", import.meta.url).href;
    await writeFile(
      child,
      `
   import {createBotStore} from ${JSON.stringify(storeUrl)};
   import {captureWorkflowArtifacts} from ${JSON.stringify(artifactUrl)};
   import {writeFile,mkdir} from "node:fs/promises";
   import {join} from "node:path";
   const [db,root]=process.argv.slice(2);const store=await createBotStore(db),w=store.workflow;
   const bot=await store.createBot({name:"Worker",instructions:"",color:"#123456",runtimeMode:"default"});
   const t=await w.createTemplate({requestId:"t",name:"Restart",stages:[{name:"Manifest",executorKind:"manual",instructions:"manifest",outputFiles:["tasks.json"],requireApproval:true},{name:"Production",botId:bot.id,instructions:"produce",fanout:{sourceStageIndex:0,manifestPath:"tasks.json",concurrencyLimit:1},requireApproval:true}]});
   await w.publishTemplate(t.id,t.revision);let r=await w.createRun({requestId:"r",templateId:t.id,templateVersion:1,name:"r",workspacePath:root});await w.startRun(r.id,r.revision);r=await w.getRun(r.id);
   const source=r.stages[0].attempt;await writeFile(join(root,"tasks.json"),JSON.stringify({tasks:[{key:"a",name:"A",instructions:"A"},{key:"b",name:"B",instructions:"B"}]}));await mkdir(join(root,"snap"));
   await w.completeManual(r.id,r.revision,source.id,"manifest",await captureWorkflowArtifacts(root,join(root,"snap"),["tasks.json"]));r=await w.getRun(r.id);
   const a=await w.decide(r.id,{expectedRevision:r.revision,attemptId:source.id,resultDigest:r.stages[0].attempt.resultDigest,decision:"approve"});
   const c=await store.createConversation({kind:"direct",botId:bot.id,workspacePath:root},a.conversationId);const m=await store.appendUserWithReplies({conversationId:c.id,content:a.prompt,requestId:a.id,botIds:[bot.id]});
   await w.attachReply(a.id,c.id,m.replies[0].id);await w.markSending(a.id,"fixture-restart-thread");await w.markStarted(a.id,"fixture-restart-thread","fixture-restart-turn");
   console.log(JSON.stringify({id:r.id,stageId:r.stages[1].id,taskId:a.taskId,attemptId:a.id}));process.exit(0);
  `,
    );
    const output = execFileSync(process.execPath, ["--import", "tsx", child, dbPath, root], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 20000,
    })
      .trim()
      .split("\n")
      .at(-1)!;
    const before = JSON.parse(output);
    const reopened = await createBotStore(dbPath),
      w = reopened.workflow;
    let r = (await w.getRun(before.id))!;
    expect(r.state).toBe("blocked");
    expect(r.stages[1]!.tasks?.map((t) => t.state)).toEqual(["blocked", "pending"]);
    expect(await w.claimFanoutTasks(before.id, before.stageId)).toEqual([]);
    const receipt = await w.reconciliationReceipt(before.id, r.revision, before.taskId);
    expect(receipt).toMatchObject({
      id: before.attemptId,
      threadId: "fixture-restart-thread",
      turnId: "fixture-restart-turn",
    });
    await w.reconcileAttempt(before.id, r.revision, receipt, "failed", "fixture terminal error");
    r = (await w.getRun(before.id))!;
    expect(r.stages[1]!.tasks?.map((t) => t.state)).toEqual(["failed", "pending"]);
    const retry = (await w.retryFanoutTask(before.id, before.taskId, r.revision))!;
    expect(retry.id).not.toBe(before.attemptId);
    expect(retry.taskId).toBe(before.taskId);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
