import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CodexAppServerClient, AppServerRequest } from "../src/app-server.js";

it("keeps an Agent stage open for multiple turns on the same Thread, then submits the latest result to existing gates", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-collaboration-"));
  let threadCount = 0,
    turnCount = 0;
  const calls: { threadId: string; input: unknown }[] = [];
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
      return { id: "native-thread-" + ++threadCount };
    },
    async resumeThread() {
      return {};
    },
    async startTurn(input: { threadId: string; input: unknown }) {
      calls.push(input);
      ++turnCount;
      return {
        id: "native-turn-" + turnCount,
        status: { type: "completed" },
        items: [{ id: "item", type: "agentMessage", text: "result-" + turnCount }],
      };
    },
  } as unknown as CodexAppServerClient;
  try {
    const app = createApp({ appServer, workspacePath: root });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const get = async (path: string) => (await app.request(path)).json();
    const bot = (
      await (
        await post("/v1/bots", { name: "Clarifier", color: "#123456", instructions: "" })
      ).json()
    ).bot;
    const stage = {
      name: "Clarify",
      botId: bot.id,
      instructions: "Clarify",
      interactionMode: "collaborative",
      requireApproval: true,
    };
    const created = await post("/v1/workflow/templates", {
      requestId: "template",
      name: "Collaborative",
      stages: [
        stage,
        { name: "Next", executorKind: "manual", instructions: "Next", requireApproval: true },
      ],
    });
    expect(created.status).toBe(201);
    const t = (await created.json()).template;
    await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: t.revision });
    let run = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "run",
          templateId: t.id,
          templateVersion: 1,
          name: "R",
          workspacePath: root,
        })
      ).json()
    ).run;
    const path = "/v1/workflow/runs/" + run.id;
    const wait = async (state: string) => {
      for (let i = 0; i < 100; i++) {
        run = (await get(path)).run;
        if (run.state === state) return;
        await new Promise((r) => setTimeout(r, 30));
      }
      expect(run.state).toBe(state);
    };
    await post(path + "/actions", { action: "start", expectedRevision: run.revision });
    await wait("waiting_collaboration");
    const attempt = run.stages[0].attempt,
      conversationId = run.stages[0].conversationId;
    expect(attempt).toMatchObject({
      phase: "waiting_collaboration",
      threadId: "native-thread-1",
      turnId: "native-turn-1",
      decision: null,
      resultDigest: null,
    });
    expect(run.stages[1].state).toBe("pending");
    const chat = "/v1/bot-conversations/" + conversationId;
    const submit = "/v1/workflow/attempts/" + attempt.id + "/submit-collaboration";
    expect((await get(chat)).conversation.workflow.collaborationTurnId).toBe("native-turn-1");
    expect((await post(submit, { conversationId, expectedTurnId: "stale" })).status).toBe(409);
    const message = { requestId: "clarify-more", text: "New requirement" };
    expect((await post(chat + "/messages", message)).status).toBe(201);
    await wait("waiting_collaboration");
    expect(run.stages[0].conversationId).toBe(conversationId);
    expect(run.stages[0].attempt).toMatchObject({
      id: attempt.id,
      threadId: "native-thread-1",
      turnId: "native-turn-2",
      phase: "waiting_collaboration",
    });
    expect(threadCount).toBe(1);
    expect(calls.map((c) => c.threadId)).toEqual(["native-thread-1", "native-thread-1"]);
    expect(JSON.stringify(calls[1]!.input)).toContain("New requirement");
    expect((await post(chat + "/messages", message)).status).toBe(200);
    expect(turnCount).toBe(2);
    const materialPath = "/v1/workflow/attempts/" + attempt.id + "/collaboration-material";
    const upload = {
      conversationId,
      expectedTurnId: "native-turn-2",
      requestId: "doc-material",
      upload: {
        path: "requirements.txt",
        base64: Buffer.from("SYNTHETIC MATERIAL").toString("base64"),
      },
    };
    expect((await post(materialPath, upload)).status).toBe(200);
    await wait("waiting_collaboration");
    expect(threadCount).toBe(1);
    expect(run.stages[0].attempt.turnId).toBe("native-turn-3");
    expect(JSON.stringify(calls[2]!.input)).toContain("requirements.txt");
    expect(JSON.stringify(calls[2]!.input)).toContain("snapshotPath");
    expect((await post(materialPath, upload)).status).toBe(200);
    expect(turnCount).toBe(3);
    // Pause makes even the idle collaboration non-writable and resume restores it.
    expect(
      (await post(path + "/actions", { action: "pause", expectedRevision: run.revision })).status,
    ).toBe(200);
    await wait("paused");
    expect((await post(chat + "/messages", { requestId: "paused", text: "No" })).status).toBe(409);
    expect(
      (await post(path + "/actions", { action: "resume", expectedRevision: run.revision })).status,
    ).toBe(200);
    await wait("waiting_collaboration");
    expect((await post(submit, { conversationId, expectedTurnId: "native-turn-3" })).status).toBe(
      200,
    );
    await wait("waiting_review");
    expect(run.stages[0].attempt.resultText).toBe("result-3");
    expect(run.stages[0].attempt.resultDigest).toMatch(/^[a-f0-9]{64}$/);
    expect((await post(chat + "/messages", { requestId: "late", text: "No" })).status).toBe(409);
    const previousDigest = run.stages[0].attempt.resultDigest;
    expect(
      (
        await post(path + "/decisions", {
          expectedRevision: run.revision,
          attemptId: attempt.id,
          decision: "reject",
          reason: "Please refine",
          resultDigest: previousDigest,
        })
      ).status,
    ).toBe(200);
    await wait("blocked");
    expect(
      (await post(path + "/actions", { action: "retry", expectedRevision: run.revision })).status,
    ).toBe(200);
    await wait("waiting_collaboration");
    const rework = run.stages[0].attempt;
    expect(rework.id).not.toBe(attempt.id);
    expect(rework.threadId).toBe("native-thread-1");
    expect(run.stages[0].conversationId).toBe(conversationId);
    expect(threadCount).toBe(1);
    expect(JSON.stringify(calls[3]!.input)).toContain("Please refine");
    const history = (await get("/v1/workflow/stages/" + run.stages[0].id + "/attempts")).attempts;
    expect(history[0]).toMatchObject({
      id: attempt.id,
      conversationId,
      decision: "reject",
      resultDigest: previousDigest,
    });
    expect(
      (
        await post("/v1/workflow/attempts/" + rework.id + "/submit-collaboration", {
          conversationId,
          expectedTurnId: "native-turn-4",
        })
      ).status,
    ).toBe(200);
    await wait("waiting_review");
    expect(
      (
        await post(path + "/decisions", {
          expectedRevision: run.revision,
          attemptId: rework.id,
          decision: "approve",
          resultDigest: run.stages[0].attempt.resultDigest,
        })
      ).status,
    ).toBe(200);
    await wait("waiting_manual");
    expect(run.stages[0].state).toBe("accepted");
    expect(turnCount).toBe(4);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("returns an unapproved automatic candidate to the same Thread without recording a rejection", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-auto-reopen-"));
  let threadCount = 0,
    turnCount = 0;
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
      return { id: "auto-thread-" + ++threadCount };
    },
    async resumeThread() {
      return {};
    },
    async startTurn() {
      return {
        id: "auto-turn-" + ++turnCount,
        status: { type: "completed" },
        items: [{ id: "item", type: "agentMessage", text: "result-" + turnCount }],
      };
    },
  } as unknown as CodexAppServerClient;
  try {
    const app = createApp({ appServer, workspacePath: root });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const get = async (path: string) => (await app.request(path)).json();
    const bot = (
      await (
        await post("/v1/bots", { name: "Clarifier", color: "#123456", instructions: "" })
      ).json()
    ).bot;
    const t = (
      await (
        await post("/v1/workflow/templates", {
          requestId: "template",
          name: "Automatic",
          stages: [
            {
              name: "Collect",
              botId: bot.id,
              instructions: "Collect",
              interactionMode: "automatic",
              requireApproval: true,
            },
            { name: "Next", executorKind: "manual", instructions: "Next", requireApproval: true },
          ],
        })
      ).json()
    ).template;
    await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: t.revision });
    let run = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "run",
          templateId: t.id,
          templateVersion: 1,
          name: "R",
          workspacePath: root,
        })
      ).json()
    ).run;
    const path = "/v1/workflow/runs/" + run.id;
    const wait = async (state: string) => {
      for (let i = 0; i < 100; i++) {
        run = (await get(path)).run;
        if (run.state === state) return;
        await new Promise((r) => setTimeout(r, 30));
      }
      expect(run.state).toBe(state);
    };
    await post(path + "/actions", { action: "start", expectedRevision: run.revision });
    await wait("waiting_review"); // no human question, normal auto submission stays unchanged
    const prior = run.stages[0].attempt,
      cid = run.stages[0].conversationId,
      approvalRevision = run.revision;
    expect(
      (
        await post(path + "/actions", {
          action: "return-collaboration",
          expectedRevision: approvalRevision,
        })
      ).status,
    ).toBe(200);
    await wait("waiting_collaboration");
    const current = run.stages[0].attempt;
    expect(current.id).not.toBe(prior.id);
    expect(current.threadId).toBe("auto-thread-1");
    expect(run.stages[0].conversationId).toBe(cid);
    expect(threadCount).toBe(1);
    expect(turnCount).toBe(1);
    expect(
      (
        await post("/v1/workflow/attempts/" + current.id + "/submit-collaboration", {
          conversationId: cid,
          expectedTurnId: "auto-turn-1",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await post(path + "/decisions", {
          expectedRevision: approvalRevision,
          attemptId: prior.id,
          decision: "approve",
          resultDigest: prior.resultDigest,
        })
      ).status,
    ).toBe(409);
    const history = (await get("/v1/workflow/stages/" + run.stages[0].id + "/attempts")).attempts;
    expect(history.find((a: { id: string }) => a.id === prior.id)).toMatchObject({
      decision: null,
      resultDigest: prior.resultDigest,
      supersededReason: "Returned to collaboration",
    });
    expect(
      (
        await post("/v1/bot-conversations/" + cid + "/messages", {
          requestId: "add",
          text: "Add evidence",
        })
      ).status,
    ).toBe(201);
    await wait("waiting_collaboration");
    expect(threadCount).toBe(1);
    expect(turnCount).toBe(2);
    expect(
      (
        await post("/v1/workflow/attempts/" + current.id + "/submit-collaboration", {
          conversationId: cid,
          expectedTurnId: "auto-turn-2",
        })
      ).status,
    ).toBe(200);
    await wait("waiting_review");
    expect(run.stages[0].attempt.resultText).toBe("result-2");
    expect(run.stages[1].state).toBe("pending");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps an automatic Agent's real structured question in the user collaboration flow", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-auto-question-"));
  const handlers: ((request: AppServerRequest) => void)[] = [];
  let started = false,
    answered = false;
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
    onRequest(handler: (request: AppServerRequest) => void) {
      handlers.push(handler);
      return () => {};
    },
    async startThread() {
      return { id: "asked-thread" };
    },
    async startTurn() {
      started = true;
      return { id: "asked-turn", status: { type: "inProgress" }, items: [] };
    },
    async readThread() {
      return {
        turns: [
          {
            id: "asked-turn",
            status: { type: answered ? "completed" : "inProgress" },
            items: answered
              ? [{ id: "answer", type: "agentMessage", text: "Recorded exception" }]
              : [],
          },
        ],
      };
    },
    async respondToRequest() {
      answered = true;
    },
  } as unknown as CodexAppServerClient;
  try {
    const app = createApp({ appServer, workspacePath: root });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const get = async (path: string) => (await app.request(path)).json();
    const bot = (
      await (
        await post("/v1/bots", { name: "Clarifier", color: "#123456", instructions: "" })
      ).json()
    ).bot;
    const t = (
      await (
        await post("/v1/workflow/templates", {
          requestId: "template",
          name: "Automatic",
          stages: [
            {
              name: "Collect",
              botId: bot.id,
              instructions: "Collect",
              interactionMode: "automatic",
              requireApproval: true,
            },
          ],
        })
      ).json()
    ).template;
    await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: t.revision });
    let run = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "run",
          templateId: t.id,
          templateVersion: 1,
          name: "R",
          workspacePath: root,
        })
      ).json()
    ).run;
    const path = "/v1/workflow/runs/" + run.id;
    const wait = async (predicate: () => Promise<boolean>) => {
      for (let i = 0; i < 100; i++) {
        if (await predicate()) return;
        await new Promise((r) => setTimeout(r, 40));
      }
      expect(await predicate()).toBe(true);
    };
    await post(path + "/actions", { action: "start", expectedRevision: run.revision });
    await wait(async () => started);
    run = (await get(path)).run;
    const cid = run.stages[0].conversationId;
    for (const h of handlers)
      h({
        id: 21,
        method: "item/tool/call",
        params: {
          threadId: "asked-thread",
          turnId: "asked-turn",
          tool: "relay_ask_user",
          arguments: {
            questions: [
              {
                id: "source",
                question: "Use documented flow diagram?",
                mode: "single",
                options: [{ label: "Yes" }, { label: "No" }],
              },
            ],
          },
        },
      });
    let approvalId = "";
    await wait(async () => {
      const { messages } = await get("/v1/bot-conversations/" + cid + "/messages");
      approvalId =
        messages.find(
          (m: { activity?: { details?: { approvalId?: string } } }) =>
            m.activity?.details?.approvalId,
        )?.activity.details.approvalId ?? "";
      return !!approvalId;
    });
    run = (await get(path)).run;
    expect(run.stages[0].pendingQuestions).toEqual(["Use documented flow diagram?"]);
    expect(
      (
        await post("/v1/approvals/" + encodeURIComponent(approvalId), {
          decision: "approve",
          answerGroups: [["Yes"]],
        })
      ).status,
    ).toBe(200);
    await wait(async () => {
      run = (await get(path)).run;
      return run.state === "waiting_collaboration";
    });
    expect(run.stages[0].attempt.threadId).toBe("asked-thread");
    expect(run.stages[0].pendingQuestions).toEqual([]);
    const { messages } = await get("/v1/bot-conversations/" + cid + "/messages");
    expect(
      messages.find(
        (m: { activity?: { details?: { approvalId?: string } } }) =>
          m.activity?.details?.approvalId === approvalId,
      ).activity.details.approvalAnswers,
    ).toEqual([["Yes"]]);
    expect(
      (
        await post("/v1/workflow/attempts/" + run.stages[0].attempt.id + "/submit-collaboration", {
          conversationId: cid,
          expectedTurnId: "asked-turn",
        })
      ).status,
    ).toBe(200);
    await wait(async () => {
      run = (await get(path)).run;
      return run.state === "waiting_review";
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps a typed clarification unresolved until an explicit choice on the same question in the original conversation", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-confirm-kind-"));
  let requestHandler: (request: AppServerRequest) => void = () => {};
  let turn = 0,
    answered = false;
  const responses: unknown[] = [];
  const appServer = {
    onRequest(handler: (request: AppServerRequest) => void) {
      requestHandler = handler;
      return () => {};
    },
    async startThread() {
      return { id: "same-thread" };
    },
    async resumeThread() {
      return {};
    },
    async listModels() {
      return [
        { id: "fixture", model: "fixture", isDefault: true, defaultReasoningEffort: "medium" },
      ];
    },
    async startTurn() {
      turn++;
      answered = false;
      return { id: "turn-" + turn, status: "inProgress", items: [] };
    },
    async readThread() {
      return {
        turns: [
          {
            id: "turn-" + turn,
            status: answered ? "completed" : "inProgress",
            items: answered
              ? [{ id: "item-" + turn, type: "agentMessage", text: "Current result" }]
              : [],
          },
        ],
      };
    },
    async respondToRequest(_id: unknown, response: unknown) {
      responses.push(response);
      answered = true;
    },
  } as unknown as CodexAppServerClient;
  try {
    const app = createApp({ appServer, workspacePath: root });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const get = async (path: string) => (await app.request(path)).json();
    const bot = (
      await (
        await post("/v1/bots", { name: "Clarifier", color: "#123456", instructions: "" })
      ).json()
    ).bot;
    const t = (
      await (
        await post("/v1/workflow/templates", {
          requestId: "template",
          name: "Decision",
          stages: [
            {
              name: "Collect",
              botId: bot.id,
              instructions: "Collect",
              interactionMode: "collaborative",
              requireApproval: true,
            },
          ],
        })
      ).json()
    ).template;
    await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: t.revision });
    let run = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "run",
          templateId: t.id,
          templateVersion: 1,
          name: "R",
          workspacePath: root,
        })
      ).json()
    ).run;
    const path = "/v1/workflow/runs/" + run.id;
    const wait = async (p: () => Promise<boolean>) => {
      for (let i = 0; i < 100; i++) {
        if (await p()) return;
        await new Promise((r) => setTimeout(r, 40));
      }
      expect(await p()).toBe(true);
    };
    await post(path + "/actions", { action: "start", expectedRevision: run.revision });
    await wait(async () => turn === 1);
    run = (await get(path)).run;
    const cid = run.stages[0].conversationId;
    const chat = "/v1/bot-conversations/" + cid;
    const ask = async (kind: "choice" | "clarification", answer: string) => {
      requestHandler({
        id: turn,
        method: "item/tool/call",
        params: {
          threadId: "same-thread",
          turnId: "turn-" + turn,
          tool: "relay_ask_user",
          arguments: {
            questions: [
              {
                id: "criteria",
                question: "Accept the criteria?",
                context: "Each page must match the approved text.",
                mode: "single",
                options: [{ label: "Yes" }, { label: "No" }],
              },
            ],
          },
        },
      });
      let approvalId = "";
      await wait(async () => {
        approvalId =
          (await get(chat + "/messages")).messages.find(
            (m: any) => m.activity?.turnId === "turn-" + turn && m.activity?.details?.approvalId,
          )?.activity.details.approvalId ?? "";
        return !!approvalId;
      });
      expect(
        (
          await post("/v1/approvals/" + encodeURIComponent(approvalId), {
            decision: "approve",
            answerGroups: [[answer]],
            answerKinds: [kind],
          })
        ).status,
      ).toBe(200);
      await wait(async () => {
        run = (await get(path)).run;
        return run.state === "waiting_collaboration";
      });
      expect(
        (await get(chat + "/messages")).messages.find(
          (m: any) => m.activity?.details?.approvalId === approvalId,
        ).activity.details.approvalAnswerKinds,
      ).toEqual([kind]);
    };
    await ask("clarification", "What criteria?");
    const submit = "/v1/workflow/attempts/" + run.stages[0].attempt.id + "/submit-collaboration";
    expect((await post(submit, { conversationId: cid, expectedTurnId: "turn-1" })).status).toBe(
      409,
    );
    expect(run.stages[0].pendingQuestions).toContain("Accept the criteria?");
    expect(
      (
        await post(chat + "/messages", {
          requestId: "followup",
          text: "Please explain and ask again",
        })
      ).status,
    ).toBe(201);
    await wait(async () => turn === 2);
    await ask("choice", "Yes");
    expect(run.stages[0].pendingQuestions).toEqual([]);
    expect((await post(submit, { conversationId: cid, expectedTurnId: "turn-2" })).status).toBe(
      200,
    );
    expect(JSON.stringify(responses)).toContain("clarification");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
