import { expect, it } from "vitest";
import { createBotStore } from "../src/bot-store.js";
import { captureWorkflowArtifacts } from "../src/workflow-light-artifacts.js";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
it("materializes a frozen task manifest only from the exact accepted upstream snapshot, preserving linear virtual slots and stable task IDs", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-fanout-"));
  try {
    const store = await createBotStore(":memory:"),
      w = store.workflow;
    const bot = await store.createBot({
      name: "Worker",
      instructions: "",
      color: "#123456",
      runtimeMode: "default",
    });
    const t = await w.createTemplate({
      requestId: "t",
      name: "Fanout",
      stages: [
        {
          name: "Manifest",
          executorKind: "manual",
          instructions: "Manifest",
          outputFiles: ["tasks.json"],
          requireApproval: true,
        },
        { name: "Barrier", executorKind: "manual", instructions: "Barrier", requireApproval: true },
        { name: "Production", botId: bot.id, instructions: "Production", requireApproval: true },
      ],
    });
    await w.publishTemplate(t.id, t.revision);
    let r = await w.createRun({
      requestId: "r",
      templateId: t.id,
      templateVersion: 1,
      name: "r",
      workspacePath: root,
    });
    await w.startRun(r.id, r.revision);
    r = (await w.getRun(r.id))!;
    const source = r.stages[0]!.attempt!,
      target = r.stages[2]!.id;
    expect(await w.listExecutionSlots(target)).toMatchObject([
      { key: "default", id: target, attemptId: null },
    ]);
    const manifest = {
      tasks: [
        { key: "a", name: "A", instructions: "first", outputFiles: ["a.md"] },
        { key: "b", name: "B", instructions: "second", outputFiles: ["b.md"] },
        { key: "c", name: "C", instructions: "third", outputFiles: ["c.md"] },
      ],
    };
    await writeFile(join(root, "tasks.json"), JSON.stringify(manifest));
    const dest = join(root, "snap");
    await mkdir(dest);
    await w.completeManual(
      r.id,
      r.revision,
      source.id,
      "manifest",
      await captureWorkflowArtifacts(root, dest, ["tasks.json"]),
    );
    r = (await w.getRun(r.id))!;
    await expect(
      w.materializeFanoutTasks(r.id, target, source.id, "tasks.json", 2),
    ).rejects.toThrow("accepted upstream");
    await w.decide(r.id, {
      expectedRevision: r.revision,
      attemptId: source.id,
      resultDigest: r.stages[0]!.attempt!.resultDigest!,
      decision: "approve",
    });
    r = (await w.getRun(r.id))!;
    const out = await w.materializeFanoutTasks(r.id, target, source.id, "tasks.json", 2);
    expect(out.tasks.map((t) => [t.key, t.definition.botId, t.definition.outputFiles])).toEqual([
      ["a", bot.id, ["a.md"]],
      ["b", bot.id, ["b.md"]],
      ["c", bot.id, ["c.md"]],
    ]);
    expect(out.plan.ready).toEqual(["a", "b"]);
    const again = await w.materializeFanoutTasks(r.id, target, source.id, "tasks.json", 2);
    expect(again.tasks.map((t) => t.id)).toEqual(out.tasks.map((t) => t.id));
    await expect(
      w.materializeFanoutTasks(r.id, target, source.id, "tasks.json", 1),
    ).rejects.toThrow("already frozen");
    expect((await w.listExecutionSlots(target)).map((t) => [t.key, t.attemptId])).toEqual([
      ["a", null],
      ["b", null],
      ["c", null],
    ]);
    expect((await w.getRun(r.id))?.stages[2]!.state).toBe("pending");
    await expect(w.claimFanoutTasks(r.id, target)).rejects.toThrow("Earlier stages");
    const barrier = r.stages[1]!.attempt!;
    await w.completeManual(r.id, r.revision, barrier.id, "barrier", []);
    r = (await w.getRun(r.id))!;
    const first = (await w.decide(r.id, {
      expectedRevision: r.revision,
      attemptId: barrier.id,
      resultDigest: r.stages[1]!.attempt!.resultDigest!,
      decision: "approve",
    }))!;
    expect([first.taskKey, ...first.siblings!.map((x) => x.taskKey)]).toEqual(["a", "b"]);
    expect(first.conversationId).not.toBe(first.siblings![0]!.conversationId);
    expect(first.bot.id).toBe(bot.id);
    expect(first.inputArtifacts).toHaveLength(1);
    expect(await w.claimFanoutTasks(r.id, target)).toEqual([]);
    expect((await w.listExecutionSlots(target)).map((t) => t.state)).toEqual([
      "reserved",
      "reserved",
      "pending",
    ]);
    expect(await store.listConversations()).toHaveLength(0);
    // Fixture receipt binding through existing canonical BOT conversation; no model/network simulated as real.
    const conv = await store.createConversation(
      { kind: "direct", botId: bot.id, workspacePath: root },
      first.conversationId,
    );
    const messages = await store.appendUserWithReplies({
      conversationId: conv.id,
      content: first.prompt,
      requestId: first.id,
      botIds: [bot.id],
    });
    await w.attachReply(first.id, conv.id, messages.replies[0]!.id);
    await w.markSending(first.id, "fixture-thread");
    await expect(w.markSending(first.id, "duplicate")).rejects.toThrow();
    await w.markStarted(first.id, "fixture-thread", "fixture-turn");
    expect((await w.listExecutionSlots(target)).map((t) => t.state)).toEqual([
      "acknowledged",
      "reserved",
      "pending",
    ]);
    expect((await w.getRun(r.id))?.stages[2]!.conversationId).toBeNull();
    await w.settleAttempt(first.id, "fixture disconnect");
    expect((await w.getRun(r.id))?.state).toBe("blocked");
    expect((await w.listExecutionSlots(target)).map((t) => t.state)).toEqual([
      "blocked",
      "reserved",
      "pending",
    ]);
    expect(await w.claimFanoutTasks(r.id, target)).toEqual([]);
    // Known receipt remains isolated from its reserved sibling. Cancellation must not pretend a blocked task has terminated.
    r = (await w.getRun(r.id))!;
    const receipts = await w.cancelRun(r.id, r.revision);
    expect(receipts).toMatchObject({
      kind: "fanout",
      receipts: [{ attemptId: first.id, threadId: "fixture-thread", turnId: "fixture-turn" }],
    });
    r = (await w.getRun(r.id))!;
    expect(r.state).toBe("cancel_requested");
    expect((await w.listExecutionSlots(target)).map((t) => t.state)).toEqual([
      "blocked",
      "cancelled",
      "cancelled",
    ]);
    const recovery = await w.reconciliationReceipt(r.id, r.revision, first.taskId);
    expect(recovery).toMatchObject({
      kind: "producer",
      id: first.id,
      threadId: "fixture-thread",
      turnId: "fixture-turn",
    });
    await w.reconcileAttempt(r.id, r.revision, recovery, "interrupted", "cancel verified");
    expect((await w.getRun(r.id))?.state).toBe("cancelled");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("task-level approval and local retry retain accepted siblings and require a final aggregate approval", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-fanout-full-"));
  try {
    const store = await createBotStore(":memory:"),
      w = store.workflow;
    const bot = await store.createBot({
      name: "Worker",
      instructions: "",
      color: "#123456",
      runtimeMode: "default",
    });
    const t = await w.createTemplate({
      requestId: "t",
      name: "Fanout",
      stages: [
        {
          name: "Manifest",
          executorKind: "manual",
          instructions: "manifest",
          outputFiles: ["tasks.json"],
          requireApproval: false,
        },
        { name: "Barrier", executorKind: "manual", instructions: "barrier", requireApproval: true },
        { name: "Production", botId: bot.id, instructions: "produce", requireApproval: true },
      ],
    });
    await w.publishTemplate(t.id, t.revision);
    let r = await w.createRun({
      requestId: "r",
      templateId: t.id,
      templateVersion: 1,
      name: "r",
      workspacePath: root,
    });
    await w.startRun(r.id, r.revision);
    r = (await w.getRun(r.id))!;
    const source = r.stages[0]!.attempt!,
      parent = r.stages[2]!.id;
    await writeFile(
      join(root, "tasks.json"),
      JSON.stringify({
        tasks: ["a", "b", "c"].map((key) => ({ key, name: key, instructions: "produce " + key })),
      }),
    );
    const dest = join(root, "snap");
    await mkdir(dest);
    await w.completeManual(
      r.id,
      r.revision,
      source.id,
      "manifest",
      await captureWorkflowArtifacts(root, dest, ["tasks.json"]),
    );
    r = (await w.getRun(r.id))!;
    const materialized = await w.materializeFanoutTasks(r.id, parent, source.id, "tasks.json", 2);
    const barrier = r.stages[1]!.attempt!;
    await w.completeManual(r.id, r.revision, barrier.id, "barrier", []);
    r = (await w.getRun(r.id))!;
    const first = (await w.decide(r.id, {
      expectedRevision: r.revision,
      attemptId: barrier.id,
      resultDigest: r.stages[1]!.attempt!.resultDigest!,
      decision: "approve",
    }))!;
    const a = first,
      b = first.siblings![0]!;
    async function startTask(task: typeof first) {
      const conv = await store.createConversation(
        { kind: "direct", botId: task.bot.id, workspacePath: root },
        task.conversationId,
      );
      const msg = await store.appendUserWithReplies({
        conversationId: conv.id,
        content: task.prompt,
        requestId: task.id,
        botIds: [task.bot.id],
      });
      const reply = msg.replies[0]!;
      await w.attachReply(task.id, conv.id, reply.id);
      await w.markSending(task.id, "thread-" + task.id);
      await w.markStarted(task.id, "thread-" + task.id, "turn-" + task.id);
      return reply.id;
    }
    async function finishTask(task: typeof first, replyId: string, text: string) {
      await store.completeMessage(replyId, text, "completed");
      return w.finishAttempt(task.id, "thread-" + task.id, "turn-" + task.id, "completed");
    }
    async function execute(task: typeof first, text: string) {
      return finishTask(task, await startTask(task), text);
    }
    async function decide(attemptId: string, decision: "approve" | "reject") {
      const current = (await w.getRun(r.id))!;
      const candidate = (await w.listAttempts(parent))!.find((a) => a.id === attemptId)!;
      return w.decide(r.id, {
        expectedRevision: current.revision,
        attemptId,
        resultDigest: String(candidate.resultDigest),
        decision,
        reason: "fixture decision",
      });
    }
    const aReply = await startTask(a);
    const beforePause = (await w.getRun(r.id))!;
    await w.pauseRun(r.id, beforePause.revision);
    expect(await finishTask(a, aReply, "result A")).toBeUndefined();
    expect((await w.getRun(r.id))?.state).toBe("pause_requested");
    expect(await w.claimWorkflowNotification(r.id)).toBe("waiting_review");
    expect(await w.claimWorkflowNotification(r.id)).toBeUndefined();
    expect(await decide(a.id, "approve")).toBeUndefined();
    expect((await w.listExecutionSlots(parent)).find((x) => x.key === "c")?.attemptId).toBeNull();
    const paused = (await w.getRun(r.id))!;
    const c = (await w.resumeRun(r.id, paused.revision))!;
    expect(c.taskKey).toBe("c");
    const cReply = await startTask(c);
    await execute(b, "bad B");
    await decide(b.id, "reject");
    expect((await w.getRun(r.id))?.state).toBe("blocked");
    await finishTask(c, cReply, "result C");
    await decide(c.id, "approve");
    expect((await w.listExecutionSlots(parent)).map((x) => x.state)).toEqual([
      "accepted",
      "rejected",
      "accepted",
    ]);
    r = (await w.getRun(r.id))!;
    const retry = (await w.retryFanoutTask(r.id, materialized.tasks[1]!.id, r.revision))!;
    expect(retry.taskKey).toBe("b");
    expect(retry.id).not.toBe(b.id);
    expect(retry.prompt).toContain("fixture decision");
    await execute(retry, "result B");
    await decide(retry.id, "approve");
    r = (await w.getRun(r.id))!;
    expect(r.state).toBe("waiting_review");
    const aggregate = r.stages[2]!.attempt!;
    expect(aggregate).toMatchObject({ executorKind: "aggregate", threadId: null, turnId: null });
    expect(aggregate.resultText).toContain("result A");
    expect(aggregate.resultText).toContain("result B");
    expect(aggregate.resultText).not.toContain("bad B");
    expect((await w.listExecutionSlots(parent)).map((x) => x.attemptId)).toEqual([
      a.id,
      retry.id,
      c.id,
    ]);
    // G4: reject the aggregate, then explicitly rework only the selected accepted page.
    await decide(aggregate.id, "reject");
    r = (await w.getRun(r.id))!;
    expect(r.state).toBe("blocked");
    expect((await w.listExecutionSlots(parent)).map((x) => x.attemptId)).toEqual([
      a.id,
      retry.id,
      c.id,
    ]);
    const aggregateRework = (await w.reworkAcceptedFanoutTask(
      r.id,
      materialized.tasks[1]!.id,
      r.revision,
    ))!;
    expect(aggregateRework.taskKey).toBe("b");
    expect(aggregateRework.id).not.toBe(retry.id);
    await execute(aggregateRework, "result B revised after aggregate review");
    await decide(aggregateRework.id, "approve");
    r = (await w.getRun(r.id))!;
    expect(r.state).toBe("waiting_review");
    const newAggregate = r.stages[2]!.attempt!;
    expect(newAggregate.id).not.toBe(aggregate.id);
    expect(newAggregate.resultText).toContain("result B revised after aggregate review");
    expect((await w.listExecutionSlots(parent)).map((x) => x.attemptId)).toEqual([
      a.id,
      aggregateRework.id,
      c.id,
    ]);
    await expect(
      w.decide(r.id, {
        expectedRevision: r.revision,
        attemptId: aggregate.id,
        resultDigest: aggregate.resultDigest!,
        decision: "approve",
      }),
    ).rejects.toThrow();
    await w.decide(r.id, {
      expectedRevision: r.revision,
      attemptId: newAggregate.id,
      resultDigest: newAggregate.resultDigest!,
      decision: "approve",
    });
    expect((await w.getRun(r.id))?.state).toBe("completed");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps machine and independent Reviewer gates mandatory for an individual fan-out task before aggregate gate", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-fanout-review-"));
  try {
    const store = await createBotStore(":memory:"),
      w = store.workflow;
    const worker = await store.createBot({
      name: "Worker",
      instructions: "",
      color: "#123456",
      runtimeMode: "default",
    });
    const reviewer = await store.createBot({
      name: "Reviewer",
      instructions: "",
      color: "#654321",
      runtimeMode: "default",
    });
    const t = await w.createTemplate({
      requestId: "t",
      name: "Fanout",
      stages: [
        {
          name: "Manifest",
          executorKind: "manual",
          instructions: "manifest",
          outputFiles: ["tasks.json"],
          requireApproval: false,
        },
        { name: "Barrier", executorKind: "manual", instructions: "barrier", requireApproval: true },
        {
          name: "Production",
          botId: worker.id,
          instructions: "produce",
          requireApproval: false,
          validatorId: "json-object-v1",
          reviewer: { botId: reviewer.id, criteria: "Check JSON" },
        },
      ],
    });
    await w.publishTemplate(t.id, t.revision);
    let r = await w.createRun({
      requestId: "r",
      templateId: t.id,
      templateVersion: 1,
      name: "r",
      workspacePath: root,
    });
    await w.startRun(r.id, r.revision);
    r = (await w.getRun(r.id))!;
    const source = r.stages[0]!.attempt!,
      parent = r.stages[2]!.id;
    await writeFile(
      join(root, "tasks.json"),
      JSON.stringify({ tasks: [{ key: "a", name: "A", instructions: "produce JSON" }] }),
    );
    const dest = join(root, "snap");
    await mkdir(dest);
    await w.completeManual(
      r.id,
      r.revision,
      source.id,
      "manifest",
      await captureWorkflowArtifacts(root, dest, ["tasks.json"]),
    );
    r = (await w.getRun(r.id))!;
    await w.materializeFanoutTasks(r.id, parent, source.id, "tasks.json", 2);
    const barrier = r.stages[1]!.attempt!;
    await w.completeManual(r.id, r.revision, barrier.id, "barrier", []);
    r = (await w.getRun(r.id))!;
    const task = (await w.decide(r.id, {
      expectedRevision: r.revision,
      attemptId: barrier.id,
      resultDigest: r.stages[1]!.attempt!.resultDigest!,
      decision: "approve",
    }))!;
    const c = await store.createConversation(
      { kind: "direct", botId: task.bot.id, workspacePath: root },
      task.conversationId,
    );
    const m = await store.appendUserWithReplies({
      conversationId: c.id,
      content: task.prompt,
      requestId: task.id,
      botIds: [task.bot.id],
    });
    await w.attachReply(task.id, c.id, m.replies[0]!.id);
    await w.markSending(task.id, "fixture-producer");
    await w.markStarted(task.id, "fixture-producer", "fixture-turn");
    r = (await w.getRun(r.id))!;
    await w.pauseRun(r.id, r.revision);
    await store.completeMessage(m.replies[0]!.id, '{"result":"OK"}', "completed");
    expect(
      await w.finishAttempt(task.id, "fixture-producer", "fixture-turn", "completed"),
    ).toBeUndefined();
    r = (await w.getRun(r.id))!;
    expect(["paused", "pause_requested"]).toContain(r.state);
    expect((await w.listAttempts(parent))!.find((a) => a.id === task.id)?.review).toBeNull();
    const rev = (await w.resumeRun(r.id, r.revision))!;
    expect(rev.kind).toBe("reviewer");
    expect(rev.bot.id).toBe(reviewer.id);
    expect(rev.conversationId).not.toBe(task.conversationId);
    const candidate = (await w.listAttempts(parent))!.find((a) => a.id === task.id)!;
    expect(candidate.machineEvidence?.decision).toBe("pass");
    r = (await w.getRun(r.id))!;
    expect(r.stages[2]!.attempt).toBeNull();
    await expect(
      w.decide(r.id, {
        expectedRevision: r.revision,
        attemptId: task.id,
        resultDigest: String(candidate.resultDigest),
        decision: "approve",
      }),
    ).rejects.toThrow();
    const rc = await store.createConversation(
      { kind: "direct", botId: rev.bot.id, workspacePath: root },
      rev.conversationId,
    );
    const rmq = await store.appendUserWithReplies({
      conversationId: rc.id,
      content: rev.prompt,
      requestId: rev.id,
      botIds: [rev.bot.id],
    });
    await w.attachReviewReply(rev.id, rc.id, rmq.replies[0]!.id);
    await w.markReviewSending(rev.id, "fixture-reviewer");
    await w.markReviewStarted(rev.id, "fixture-reviewer", "fixture-review-turn");
    await store.completeMessage(
      rmq.replies[0]!.id,
      JSON.stringify({
        artifactDigest: candidate.resultDigest,
        decision: "pass",
        reason: "Valid JSON",
      }),
      "completed",
    );
    await w.finishReview(rev.id, "fixture-reviewer", "fixture-review-turn", "completed");
    r = (await w.getRun(r.id))!;
    expect(r.state).toBe("waiting_review");
    expect(r.stages[2]!.attempt!.executorKind).toBe("aggregate");
    expect((await w.listAttempts(parent))!.find((a) => a.id === task.id)!.review?.decision).toBe(
      "pass",
    );
    await w.decide(r.id, {
      expectedRevision: r.revision,
      attemptId: r.stages[2]!.attempt!.id,
      resultDigest: r.stages[2]!.attempt!.resultDigest!,
      decision: "approve",
    });
    expect((await w.getRun(r.id))?.state).toBe("completed");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("blocks an invalid accepted manifest atomically, then revises its upstream snapshot before dispatch", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-invalid-fanout-"));
  try {
    const store = await createBotStore(":memory:"),
      w = store.workflow;
    const bot = await store.createBot({
      name: "Worker",
      instructions: "",
      color: "#123456",
      runtimeMode: "default",
    });
    const t = await w.createTemplate({
      requestId: "t",
      name: "Manifest fix",
      stages: [
        {
          name: "Manifest",
          executorKind: "manual",
          instructions: "Manifest",
          outputFiles: ["tasks.json"],
          requireApproval: true,
        },
        {
          name: "Production",
          botId: bot.id,
          instructions: "Produce",
          fanout: { sourceStageIndex: 0, manifestPath: "tasks.json", concurrencyLimit: 2 },
          requireApproval: true,
        },
      ],
    });
    await w.publishTemplate(t.id, t.revision);
    let run = await w.createRun({
      requestId: "r",
      templateId: t.id,
      templateVersion: 1,
      name: "R",
      workspacePath: root,
    });
    await w.startRun(run.id, run.revision);
    run = (await w.getRun(run.id))!;
    const stageId = run.stages[0]!.id,
      targetId = run.stages[1]!.id,
      oldAttempt = run.stages[0]!.attempt!.id;
    const writeManifest = async (directory: string, outputFiles: string[]) => {
      await writeFile(
        join(root, "tasks.json"),
        JSON.stringify({
          tasks: [
            { key: "valid", name: "Valid", instructions: "Valid", outputFiles: ["a.md"] },
            { key: "second", name: "Second", instructions: "Second", outputFiles },
          ],
        }),
      );
      const destination = join(root, directory);
      await mkdir(destination);
      return captureWorkflowArtifacts(root, destination, ["tasks.json"]);
    };
    const oldArtifacts = await writeManifest("old", ["report", "report/page.md"]);
    await w.completeManual(run.id, run.revision, oldAttempt, "manifest", oldArtifacts);
    run = (await w.getRun(run.id))!;
    const oldDigest = run.stages[0]!.attempt!.resultDigest!;
    expect(
      await w.decide(run.id, {
        expectedRevision: run.revision,
        attemptId: oldAttempt,
        resultDigest: oldDigest,
        decision: "approve",
      }),
    ).toBeUndefined();
    run = (await w.getRun(run.id))!;
    expect(run.state).toBe("blocked");
    expect(run.stages[1]).toMatchObject({
      state: "blocked",
      blockReason: expect.stringContaining("Invalid accepted task manifest"),
      attempt: null,
    });
    expect(run.stages[1]!.tasks ?? []).toEqual([]);
    expect(await store.listConversations()).toHaveLength(0);
    const preview = await w.previewRevision(run.id, stageId);
    expect(preview.affected.map((item) => item.stageId)).toEqual([stageId, targetId]);
    await w.applyRevision(run.id, stageId, preview.expectedRevision, "Correct overlapping files");
    run = (await w.getRun(run.id))!;
    expect(run.state).toBe("waiting_manual");
    const newAttempt = run.stages[0]!.attempt!.id;
    expect(newAttempt).not.toBe(oldAttempt);
    const corrected = await writeManifest("corrected", ["report/page.md", "report/notes.md"]);
    expect(corrected[0]!.sha256).not.toBe(oldArtifacts[0]!.sha256);
    await w.completeManual(run.id, run.revision, newAttempt, "corrected", corrected);
    run = (await w.getRun(run.id))!;
    const batch = await w.decide(run.id, {
      expectedRevision: run.revision,
      attemptId: newAttempt,
      resultDigest: run.stages[0]!.attempt!.resultDigest!,
      decision: "approve",
    });
    expect([batch?.taskKey, ...batch!.siblings!.map((job) => job.taskKey)]).toEqual([
      "valid",
      "second",
    ]);
    run = (await w.getRun(run.id))!;
    expect(run.state).toBe("running");
    expect(run.stages[1]!.blockReason ?? null).toBeNull();
    expect(run.stages[1]!.tasks).toHaveLength(2);
    expect(
      (await w.listAttempts(stageId))!.find((attempt) => attempt.id === oldAttempt),
    ).toMatchObject({
      resultDigest: oldDigest,
      decision: "approve",
      supersededAt: expect.any(String),
    });
    expect(await store.listConversations()).toHaveLength(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
