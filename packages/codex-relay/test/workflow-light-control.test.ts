import { expect, it } from "vitest";
import { createBotStore } from "../src/bot-store.js";
async function setup(requireApproval = false, independentReviewer = false, deferProducer = false) {
  const store = await createBotStore(":memory:"),
    w = store.workflow;
  const bot = await store.createBot({
    name: "A",
    color: "#123456",
    instructions: "",
    runtimeMode: "default",
  });
  const reviewer = independentReviewer
    ? await store.createBot({
        name: "Reviewer",
        color: "#234567",
        instructions: "Review",
        runtimeMode: "default",
      })
    : undefined;
  const template = await w.createTemplate({
    requestId: "t",
    name: "Two",
    stages: ["First", "Second"].map((name) => ({
      name,
      botId: bot.id,
      instructions: name,
      requireApproval,
      ...(reviewer ? { reviewer: { botId: reviewer.id, criteria: "Verify" } } : {}),
    })),
  });
  await w.publishTemplate(template.id, template.revision);
  const run = await w.createRun({
    requestId: "r",
    templateId: template.id,
    templateVersion: 1,
    name: "Run",
    workspacePath: "/tmp",
  });
  const attempt = (await w.startRun(run.id, run.revision))!;
  const c = await store.createConversation(
    { kind: "direct", botId: bot.id, workspacePath: "/tmp" },
    attempt.conversationId,
  );
  const created = await store.appendUserWithReplies({
    conversationId: c.id,
    content: "test",
    requestId: attempt.id,
    botIds: [bot.id],
  });
  const reply = created.replies[0]!;
  await w.attachReply(attempt.id, c.id, reply.id);
  if (!deferProducer) {
    await w.markSending(attempt.id, "native-thread");
    await w.markStarted(attempt.id, "native-thread", "native-turn");
  }
  return { store, w, run, attempt, reply };
}
it("pauses at a stage boundary, holds automatic continuation until explicit resume", async () => {
  const { w, run, attempt, reply, store } = await setup();
  const before = (await w.getRun(run.id))!;
  await w.pauseRun(run.id, before.revision);
  expect((await w.getRun(run.id))?.state).toBe("pause_requested");
  await store.completeMessage(reply.id, "first", "completed");
  expect(
    await w.finishAttempt(attempt.id, "native-thread", "native-turn", "completed"),
  ).toBeUndefined();
  const paused = (await w.getRun(run.id))!;
  expect(paused.state).toBe("paused");
  expect(paused.stages[0]?.state).toBe("waiting_review");
  expect(paused.stages[1]?.state).toBe("pending");
  const next = await w.resumeRun(run.id, paused.revision);
  expect(next?.stageId).toBe(paused.stages[1]?.id);
  expect((await w.getRun(run.id))?.stages[0]?.state).toBe("accepted");
});
it("cancellation retains the exact native receipt and does not mark cancelled before verified terminal evidence", async () => {
  const { w, run, attempt, reply, store } = await setup();
  const before = (await w.getRun(run.id))!;
  const receipt = await w.cancelRun(run.id, before.revision);
  expect(receipt).toMatchObject({ threadId: "native-thread", turnId: "native-turn" });
  expect((await w.getRun(run.id))?.state).toBe("cancel_requested");
  await store.completeMessage(reply.id, "interrupted", "interrupted");
  expect(
    await w.finishAttempt(attempt.id, "native-thread", "native-turn", "interrupted"),
  ).toBeUndefined();
  const final = (await w.getRun(run.id))!;
  expect(final.state).toBe("cancelled");
  expect(final.stages[0]?.state).toBe("cancelled");
  expect(final.stages[1]?.state).toBe("pending");
});

it("invokes the native Codex interrupt API for exactly the acknowledged Turn and keeps cancellation pending until real terminal status", async () => {
  const { createApp } = await import("../src/app.js");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "relay-native-interrupt-"));
  let terminal = false;
  const interruptions: { threadId: string; turnId: string }[] = [];
  const steers: unknown[] = [];
  try {
    const appServer = {
      async listModels() {
        return [
          {
            id: "fixture",
            model: "fixture",
            displayName: "Fixture",
            isDefault: true,
            defaultReasoningEffort: "medium",
          },
        ];
      },
      async startThread() {
        return { id: "native-thread" };
      },
      async resumeThread() {
        return {};
      },
      async startTurn() {
        return { id: "native-turn", status: { type: "inProgress" }, items: [] };
      },
      async readThread() {
        return {
          turns: [
            {
              id: "native-turn",
              status: { type: terminal ? "interrupted" : "inProgress" },
              items: [],
            },
          ],
        };
      },
      async steerTurn(input: {
        threadId: string;
        expectedTurnId: string;
        input: unknown;
        clientUserMessageId?: string;
      }) {
        steers.push(input);
        if (input.clientUserMessageId === "lost") throw new Error("fixture response lost");
        return { turnId: input.expectedTurnId };
      },
      async interruptTurn(input: { threadId: string; turnId: string }) {
        interruptions.push(input);
      },
    } as unknown as import("../src/app-server.js").CodexAppServerClient;
    const app = createApp({ appServer, workspacePath: root });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const bot = (
      await (await post("/v1/bots", { name: "A", color: "#123456", instructions: "" })).json()
    ).bot;
    const template = (
      await (
        await post("/v1/workflow/templates", {
          requestId: "t",
          name: "Two",
          stages: ["one", "two"].map((name) => ({
            name,
            botId: bot.id,
            instructions: name,
            requireApproval: false,
          })),
        })
      ).json()
    ).template;
    await post("/v1/workflow/templates/" + template.id + "/publish", { expectedRevision: 1 });
    let run = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "r",
          templateId: template.id,
          templateVersion: 1,
          name: "R",
          workspacePath: root,
        })
      ).json()
    ).run;
    const path = "/v1/workflow/runs/" + run.id;
    const read = async () => {
      run = (await (await app.request(path)).json()).run;
    };
    await post(path + "/actions", { action: "start", expectedRevision: run.revision });
    for (let i = 0; i < 100; i++) {
      await read();
      if (run.stages[0].attempt?.phase === "acknowledged") break;
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(run.stages[0].attempt.phase).toBe("acknowledged");
    const attempt = run.stages[0].attempt;
    const supplementPath = "/v1/workflow/attempts/" + attempt.id + "/supplement";
    const instruction = {
      conversationId: run.stages[0].conversationId,
      expectedTurnId: "native-turn",
      requestId: "fixture-steer",
      text: "Additional evidence",
    };
    const conversationPath = "/v1/bot-conversations/" + instruction.conversationId;
    expect(
      (await (await app.request(conversationPath)).json()).conversation.workflow.supplementTurnId,
    ).toBe("native-turn");
    expect((await post(supplementPath, { ...instruction, expectedTurnId: "wrong" })).status).toBe(
      409,
    );
    expect((await post(supplementPath, instruction)).status).toBe(200);
    expect((await post(supplementPath, instruction)).status).toBe(200);
    expect(steers).toEqual([
      {
        threadId: "native-thread",
        expectedTurnId: "native-turn",
        clientUserMessageId: "fixture-steer",
        input: [{ type: "text", text: "Additional evidence", text_elements: [] }],
      },
    ]);
    const history = await (
      await app.request("/v1/bot-conversations/" + instruction.conversationId + "/messages")
    ).json();
    expect(
      history.messages.filter((m: { content: string }) => m.content === "Additional evidence"),
    ).toHaveLength(1);

    const uncertain = { ...instruction, requestId: "lost", text: "Unknown fixture" };
    expect(await (await post(supplementPath, uncertain)).json()).toMatchObject({
      status: "unknown",
    });
    expect(await (await post(supplementPath, uncertain)).json()).toMatchObject({
      status: "unknown",
    });
    expect((await post(supplementPath, { ...uncertain, requestId: "no-resubmit" })).status).toBe(
      409,
    );
    expect(steers).toHaveLength(2);
    expect(
      (await post(path + "/actions", { action: "cancel", expectedRevision: run.revision })).status,
    ).toBe(200);
    await read();
    expect(run.state).toBe("cancel_requested");
    expect(
      (await (await app.request(conversationPath)).json()).conversation.workflow.supplementTurnId,
    ).toBeFalsy();
    expect((await post(supplementPath, { ...instruction, requestId: "late" })).status).toBe(409);
    expect(steers).toHaveLength(2);
    expect(interruptions).toEqual([{ threadId: "native-thread", turnId: "native-turn" }]);
    terminal = true;
    for (let i = 0; i < 100; i++) {
      await read();
      if (run.state === "cancelled") break;
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(run.state).toBe("cancelled");
    expect(run.stages[1].state).toBe("pending");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("reconciles only a verified native receipt and preserves prior cancellation intent after disconnection", async () => {
  const { w, run, attempt, store, reply } = await setup();
  const before = (await w.getRun(run.id))!;
  await w.cancelRun(run.id, before.revision);
  await w.settleAttempt(attempt.id, "Connection lost");
  const blocked = (await w.getRun(run.id))!;
  expect(blocked.state).toBe("cancel_requested");
  expect(blocked.stages[0]!.attempt!.phase).toBe("blocked");
  const receipt = await w.reconciliationReceipt(run.id, blocked.revision);
  expect(receipt).toMatchObject({
    id: attempt.id,
    threadId: "native-thread",
    turnId: "native-turn",
  });
  await expect(
    w.reconcileAttempt(
      run.id,
      blocked.revision,
      { ...receipt, turnId: "wrong" },
      "completed",
      "wrong",
    ),
  ).rejects.toThrow();
  await w.reconcileAttempt(run.id, blocked.revision, receipt, "completed", "native final");
  const done = (await w.getRun(run.id))!;
  expect(done.state).toBe("cancelled");
  expect(done.stages[1]?.state).toBe("pending");
  expect((await store.getMessage(reply.id))?.content).toBe("native final");
});

it("recovery reads the same Codex Thread and existing Turn instead of starting a new Turn", async () => {
  const { createApp } = await import("../src/app.js");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "relay-native-reconcile-"));
  let reads = 0,
    starts = 0,
    terminal = false;
  try {
    const appServer = {
      async listModels() {
        return [
          {
            id: "fixture",
            model: "fixture",
            displayName: "Fixture",
            isDefault: true,
            defaultReasoningEffort: "medium",
          },
        ];
      },
      async startThread() {
        return { id: "native-thread" };
      },
      async resumeThread() {
        return {};
      },
      async startTurn() {
        starts++;
        return { id: "native-turn", status: { type: "inProgress" }, items: [] };
      },
      async readThread(id: string) {
        expect(id).toBe("native-thread");
        if (reads++ === 0) throw Error("transient disconnect");
        return {
          turns: [
            {
              id: "native-turn",
              status: { type: terminal ? "completed" : "inProgress" },
              items: terminal
                ? [{ id: "reply", type: "agentMessage", text: "Recovered native result" }]
                : [],
            },
          ],
        };
      },
    } as unknown as import("../src/app-server.js").CodexAppServerClient;
    const app = createApp({ appServer, workspacePath: root });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const bot = (
      await (await post("/v1/bots", { name: "A", color: "#123456", instructions: "" })).json()
    ).bot;
    const template = (
      await (
        await post("/v1/workflow/templates", {
          requestId: "t",
          name: "One",
          stages: [{ name: "one", botId: bot.id, instructions: "test", requireApproval: true }],
        })
      ).json()
    ).template;
    await post("/v1/workflow/templates/" + template.id + "/publish", { expectedRevision: 1 });
    let run = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "r",
          templateId: template.id,
          templateVersion: 1,
          name: "R",
          workspacePath: root,
        })
      ).json()
    ).run;
    const path = "/v1/workflow/runs/" + run.id;
    const read = async () => {
      run = (await (await app.request(path)).json()).run;
    };
    await post(path + "/actions", { action: "start", expectedRevision: run.revision });
    for (let i = 0; i < 100; i++) {
      await read();
      if (run.state === "blocked") break;
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(run.state).toBe("blocked");
    const revision = run.revision;
    expect(
      (await post(path + "/actions", { action: "reconcile", expectedRevision: revision })).status,
    ).toBe(409);
    await read();
    expect(run.state).toBe("blocked");
    expect(run.revision).toBe(revision);
    expect(starts).toBe(1);
    terminal = true;
    const response = await post(path + "/actions", {
      action: "reconcile",
      expectedRevision: revision,
    });
    expect(response.status).toBe(200);
    await read();
    expect(run.state).toBe("waiting_review");
    expect(run.stages[0].attempt.resultText).toBe("Recovered native result");
    expect(starts).toBe(1);
    expect(
      (await post(path + "/actions", { action: "reconcile", expectedRevision: revision })).status,
    ).toBe(409);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("claims each actionable Workflow revision only once and advances the notification with the next gate", async () => {
  const { w, run, attempt, reply, store } = await setup(true);
  expect(await w.claimWorkflowNotification(run.id)).toBeUndefined();
  await store.completeMessage(reply.id, "candidate", "completed");
  await w.finishAttempt(attempt.id, "native-thread", "native-turn", "completed");
  expect((await w.getRun(run.id))?.state).toBe("waiting_review");
  const claims = await Promise.all([
    w.claimWorkflowNotification(run.id),
    w.claimWorkflowNotification(run.id),
  ]);
  expect(claims.filter(Boolean)).toEqual(["waiting_review"]);
  expect(await w.claimWorkflowNotification(run.id)).toBeUndefined();
});

it("records human approval during pause without dispatching the next native Session until explicit resume", async () => {
  const { w, run, attempt, reply, store } = await setup(true);
  let current = (await w.getRun(run.id))!;
  await w.pauseRun(run.id, current.revision);
  await store.completeMessage(reply.id, "review candidate", "completed");
  expect(
    await w.finishAttempt(attempt.id, "native-thread", "native-turn", "completed"),
  ).toBeUndefined();
  current = (await w.getRun(run.id))!;
  expect(current.state).toBe("paused");
  expect(await w.claimWorkflowNotification(run.id)).toBe("waiting_review");
  expect(await w.claimWorkflowNotification(run.id)).toBeUndefined();
  const decision = {
    expectedRevision: current.revision,
    attemptId: attempt.id,
    resultDigest: current.stages[0]!.attempt!.resultDigest!,
    decision: "approve" as const,
  };
  expect(await w.decide(run.id, decision)).toBeUndefined();
  current = (await w.getRun(run.id))!;
  expect(current.state).toBe("paused");
  expect(current.stages[0]!.state).toBe("accepted");
  expect(current.stages[1]!.attempt).toBeNull();
  // The exact duplicate approval is harmless.
  expect(await w.decide(run.id, decision)).toBeUndefined();
  const next = (await w.resumeRun(run.id, current.revision))!;
  expect(next.stageId).toBe(current.stages[1]!.id);
  await expect(w.resumeRun(run.id, current.revision)).rejects.toThrow();
});

it("does not submit a reserved linear producer after pause and safely retries only the known-unsent reservation on resume", async () => {
  const { w, run, attempt } = await setup(true, false, true);
  let r = (await w.getRun(run.id))!;
  await w.pauseRun(run.id, r.revision);
  await expect(w.markSending(attempt.id, "not-submitted")).rejects.toThrow();
  await w.settleAttempt(attempt.id, "Pause before submission");
  r = (await w.getRun(run.id))!;
  expect(r.state).toBe("paused");
  expect(r.stages[0]!.state).toBe("pending");
  expect(r.stages[0]!.attempt).toBeNull();
  expect((await w.listAttempts(r.stages[0]!.id))![0]).toMatchObject({
    id: attempt.id,
    phase: "failed",
    turnId: null,
  });
  const next = (await w.resumeRun(run.id, r.revision))!;
  expect(next.stageId).toBe(r.stages[0]!.id);
  expect(next.id).not.toBe(attempt.id);
});
it("does not create an independent Reviewer Session until explicit resume when the producer finishes during pause", async () => {
  const { w, run, attempt, reply, store } = await setup(true, true);
  let r = (await w.getRun(run.id))!;
  await w.pauseRun(run.id, r.revision);
  await store.completeMessage(reply.id, "candidate", "completed");
  expect(
    await w.finishAttempt(attempt.id, "native-thread", "native-turn", "completed"),
  ).toBeUndefined();
  r = (await w.getRun(run.id))!;
  expect(r.state).toBe("paused");
  expect(r.stages[0]!.state).toBe("reviewing");
  expect(r.stages[0]!.attempt!.review).toBeNull();
  await expect(
    w.decide(run.id, {
      expectedRevision: r.revision,
      attemptId: attempt.id,
      resultDigest: r.stages[0]!.attempt!.resultDigest!,
      decision: "approve",
    }),
  ).rejects.toThrow();
  const review = (await w.resumeRun(run.id, r.revision))!;
  expect(review.kind).toBe("reviewer");
  expect(review.conversationId).not.toBe(attempt.conversationId);
  expect(review.prompt).toContain("candidate");
  await expect(w.resumeRun(run.id, r.revision)).rejects.toThrow();
});

it("reserves a supplementary instruction once against the current acknowledged production receipt", async () => {
  const { w, run, attempt, reply, store } = await setup(true);
  const input = {
    conversationId: attempt.conversationId,
    expectedTurnId: "native-turn",
    requestId: "supplement-fixture",
    text: "Refine the result",
  };
  await expect(
    w.reserveSupplement(attempt.id, { ...input, expectedTurnId: "stale-turn" }),
  ).rejects.toThrow();
  await expect(
    w.reserveSupplement(attempt.id, { ...input, conversationId: "unrelated" }),
  ).rejects.toThrow();
  const receipt = await w.reserveSupplement(attempt.id, input);
  expect(receipt).toMatchObject({
    threadId: "native-thread",
    turnId: "native-turn",
    created: true,
  });
  expect(await w.reserveSupplement(attempt.id, input)).toMatchObject({
    created: false,
    status: "pending",
  });
  await expect(
    w.reserveSupplement(attempt.id, { ...input, text: "Changed body" }),
  ).rejects.toThrow();
  await expect(
    w.reserveSupplement(attempt.id, { ...input, requestId: "second-while-pending" }),
  ).rejects.toThrow();
  await w.finishSupplement(attempt.id, input.requestId, "accepted");
  expect(await w.reserveSupplement(attempt.id, input)).toMatchObject({
    created: false,
    status: "accepted",
  });
  await store.completeMessage(reply.id, "candidate", "completed");
  await w.finishAttempt(attempt.id, "native-thread", "native-turn", "completed");
  expect((await w.getRun(run.id))?.state).toBe("waiting_review");
  await expect(
    w.reserveSupplement(attempt.id, { ...input, requestId: "too-late" }),
  ).rejects.toThrow();
  const history = await w.listRunEvents(run.id);
  expect(history!.events.filter((e) => e.type === "supplement_reserved")).toHaveLength(1);
});

it("does not reserve supplements before native acknowledgement or after cancellation", async () => {
  const { w, run, attempt } = await setup(false, false, true);
  const input = {
    conversationId: attempt.conversationId,
    expectedTurnId: "native-turn",
    requestId: "supplement-fixture",
    text: "Refine",
  };
  await expect(w.reserveSupplement(attempt.id, input)).rejects.toThrow();
  await w.markSending(attempt.id, "native-thread");
  await expect(w.reserveSupplement(attempt.id, input)).rejects.toThrow();
  await w.markStarted(attempt.id, "native-thread", "native-turn");
  await w.cancelRun(run.id, (await w.getRun(run.id))!.revision);
  await expect(w.reserveSupplement(attempt.id, input)).rejects.toThrow();
});
