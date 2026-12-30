import { expect, it } from "vitest";
import { createBotStore } from "../src/bot-store.js";
it("previews and applies a confirmed upstream revision without deleting prior results or affecting an earlier accepted stage", async () => {
  const store = await createBotStore(":memory:"),
    w = store.workflow;
  const t = await w.createTemplate({
    requestId: "t",
    name: "Three",
    stages: ["A", "B", "C"].map((name) => ({
      name,
      executorKind: "manual",
      instructions: name,
      requireApproval: true,
    })),
  });
  await w.publishTemplate(t.id, t.revision);
  let r = await w.createRun({
    requestId: "r",
    templateId: t.id,
    templateVersion: 1,
    name: "r",
    workspacePath: "/tmp",
  });
  await w.startRun(r.id, r.revision);
  for (let index = 0; index < 3; index++) {
    r = (await w.getRun(r.id))!;
    const a = r.stages[index]!.attempt!;
    await w.completeManual(r.id, r.revision, a.id, "original-" + index, []);
    r = (await w.getRun(r.id))!;
    await w.decide(r.id, {
      expectedRevision: r.revision,
      attemptId: a.id,
      resultDigest: r.stages[index]!.attempt!.resultDigest!,
      decision: "approve",
    });
  }
  r = (await w.getRun(r.id))!;
  expect(r.state).toBe("completed");
  const original = r.stages.map((s) => s.attempt!.id);
  const p = await w.previewRevision(r.id, r.stages[1]!.id);
  expect(p.affected.map((s) => s.name)).toEqual(["B", "C"]);
  await expect(
    w.applyRevision(r.id, r.stages[1]!.id, p.expectedRevision - 1, "new spec"),
  ).rejects.toThrow("unchanged");
  await w.applyRevision(r.id, r.stages[1]!.id, p.expectedRevision, "Revised B requirements");
  r = (await w.getRun(r.id))!;
  expect(r.state).toBe("waiting_manual");
  expect(r.stages[0]!.attempt!.id).toBe(original[0]);
  expect(r.stages[1]!.attempt!.id).not.toBe(original[1]);
  expect(r.stages[1]!.revisionNote).toBe("Revised B requirements");
  expect(r.stages[2]!.attempt).toBeNull();
  for (let i = 1; i < 3; i++) {
    const historical = (await w.listAttempts(r.stages[i]!.id))!.find((a) => a.id === original[i])!;
    expect(historical).toMatchObject({
      decision: "approve",
      resultText: "original-" + i,
      supersededAt: expect.any(String),
      supersededReason: "Revised B requirements",
    });
  }
  const b = r.stages[1]!.attempt!;
  await w.completeManual(r.id, r.revision, b.id, "new B", []);
  r = (await w.getRun(r.id))!;
  await expect(
    w.decide(r.id, {
      expectedRevision: r.revision,
      attemptId: original[1]!,
      resultDigest: r.stages[1]!.attempt!.resultDigest!,
      decision: "approve",
    }),
  ).rejects.toThrow();
  await w.decide(r.id, {
    expectedRevision: r.revision,
    attemptId: b.id,
    resultDigest: r.stages[1]!.attempt!.resultDigest!,
    decision: "approve",
  });
  r = (await w.getRun(r.id))!;
  expect(r.stages[2]!.attempt!.id).not.toBe(original[2]);
  expect(r.stages[0]!.attempt!.id).toBe(original[0]);
});
it("refuses revision while a downstream native execution is reserved/unknown", async () => {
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
    name: "Two",
    stages: [
      { name: "A", executorKind: "manual", instructions: "A", requireApproval: false },
      { name: "B", botId: bot.id, instructions: "B", requireApproval: true },
    ],
  });
  await w.publishTemplate(t.id, t.revision);
  const r = await w.createRun({
    requestId: "r",
    templateId: t.id,
    templateVersion: 1,
    name: "r",
    workspacePath: "/tmp",
  });
  await w.startRun(r.id, r.revision);
  const started = (await w.getRun(r.id))!;
  const next = (await w.completeManual(
    r.id,
    started.revision,
    started.stages[0]!.attempt!.id,
    "a",
    [],
  ))!;
  expect(next).toHaveProperty("conversationId");
  const c = await store.createConversation(
    { kind: "direct", botId: bot.id, workspacePath: "/tmp" },
    next.conversationId,
  );
  const messages = await store.appendUserWithReplies({
    conversationId: c.id,
    content: next.prompt,
    requestId: next.id,
    botIds: [bot.id],
  });
  await w.attachReply(next.id, c.id, messages.replies[0]!.id);
  await w.markSending(next.id, "native-thread-unknown");
  await w.settleAttempt(next.id, "unknown dispatch");
  await expect(w.previewRevision(r.id, started.stages[0]!.id)).rejects.toThrow();
});

it("exposes explicit impact preview and revision-bound apply through actual Relay routes", async () => {
  const { createApp } = await import("../src/app.js");
  const app = createApp({
    appServer: {} as import("../src/app-server.js").CodexAppServerClient,
    workspacePath: "/tmp",
  });
  const post = (path: string, data: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const t = (
    await (
      await post("/v1/workflow/templates", {
        requestId: "t",
        name: "Review",
        stages: [
          {
            name: "Manual",
            executorKind: "manual",
            instructions: "Original",
            requireApproval: false,
          },
        ],
      })
    ).json()
  ).template;
  await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: 1 });
  let run = (
    await (
      await post("/v1/workflow/runs", {
        requestId: "r",
        templateId: t.id,
        templateVersion: 1,
        name: "r",
        workspacePath: "/tmp",
      })
    ).json()
  ).run;
  const path = "/v1/workflow/runs/" + run.id;
  await post(path + "/actions", { action: "start", expectedRevision: run.revision });
  run = (await (await app.request(path)).json()).run;
  await post(path + "/manual", {
    expectedRevision: run.revision,
    attemptId: run.stages[0].attempt.id,
    text: "old",
  });
  run = (await (await app.request(path)).json()).run;
  const p = await (await app.request(path + "/revision-preview/" + run.stages[0].id)).json();
  expect(p.affected).toHaveLength(1);
  expect(
    (
      await post(path + "/revise", {
        stageId: p.stageId,
        expectedRevision: p.expectedRevision - 1,
        note: "new",
      })
    ).status,
  ).toBe(409);
  const applied = await post(path + "/revise", {
    stageId: p.stageId,
    expectedRevision: p.expectedRevision,
    note: "new",
  });
  expect(applied.status).toBe(200);
  const result = (await applied.json()).run;
  expect(result.state).toBe("waiting_manual");
  expect(result.stages[0].revisionNote).toBe("new");
  expect(result.stages[0].attempt.id).not.toBe(run.stages[0].attempt.id);
  expect(
    (
      await post(path + "/revise", {
        stageId: p.stageId,
        expectedRevision: p.expectedRevision,
        note: "new",
      })
    ).status,
  ).toBe(409);
});
