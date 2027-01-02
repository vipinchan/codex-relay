import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { AppServerTurn, CodexAppServerClient } from "../src/app-server.js";

const defaultModels = [
  {
    id: "fixture",
    model: "fixture",
    displayName: "Fixture",
    isDefault: true,
    defaultReasoningEffort: "medium",
  },
];

it("uses the existing BOT runtime for three distinct stage threads and advances only on the exact accepted result", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-light-pipeline-"));
  try {
    const calls: Array<{ threadId: string; cwd: string; input: unknown }> = [];
    let threads = 0;
    const turns = new Map<string, AppServerTurn>();
    const appServer = {
      async listModels() {
        return defaultModels;
      },
      async startThread() {
        return { id: `thread-${++threads}` };
      },
      async resumeThread() {
        return {};
      },
      async startTurn(input: { threadId: string; cwd: string; input: unknown }) {
        calls.push(input);
        const turn = {
          id: `turn-${calls.length}`,
          status: { type: "completed" },
          items: [
            { id: `reply-${calls.length}`, type: "agentMessage", text: `Result ${calls.length}` },
          ],
          startedAt: null,
          completedAt: null,
        } as AppServerTurn;
        turns.set(input.threadId, turn);
        return turn;
      },
      async readThread(threadId: string) {
        return { turns: [turns.get(threadId)] };
      },
    } as unknown as CodexAppServerClient;
    const app = createApp({ appServer, workspacePath: root });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const bot = (
      await (
        await post("/v1/bots", { name: "Worker", color: "#123456", instructions: "Fixture" })
      ).json()
    ).bot;
    const template = (
      await (
        await post("/v1/workflow/templates", {
          requestId: "t",
          name: "Pipeline",
          stages: ["Draft", "Improve", "Finish"].map((name) => ({
            name,
            botId: bot.id,
            instructions: name,
            requireApproval: true,
          })),
        })
      ).json()
    ).template;
    await post(`/v1/workflow/templates/${template.id}/publish`, { expectedRevision: 1 });
    let run = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "r",
          templateId: template.id,
          templateVersion: 1,
          name: "run",
          workspacePath: root,
        })
      ).json()
    ).run;
    const path = `/v1/workflow/runs/${run.id}`;
    async function wait(state: string) {
      for (let i = 0; i < 100; i++) {
        run = (await (await app.request(path)).json()).run;
        if (run.state === state) return;
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      throw new Error("Run did not enter " + state + ": " + JSON.stringify(run));
    }
    expect(
      (await post(path + "/actions", { action: "start", expectedRevision: run.revision })).status,
    ).toBe(200);
    for (let i = 0; i < 3; i++) {
      await wait("waiting_review");
      expect(calls).toHaveLength(i + 1);
      const stage = run.stages[i];
      const attempt = stage.attempt;
      expect(stage.state).toBe("waiting_review");
      expect(attempt).toMatchObject({
        phase: "terminal",
        threadId: `thread-${i + 1}`,
        turnId: `turn-${i + 1}`,
        resultText: `Result ${i + 1}`,
      });
      expect(stage.conversationId).toBeTruthy();
      expect(
        (
          await post(`/v1/bot-conversations/${stage.conversationId}/messages`, {
            requestId: "manual",
            text: "untracked turn",
          })
        ).status,
      ).toBe(409);
      if (i > 0) expect(JSON.stringify(calls[i].input)).toContain(`Result ${i}`);
      const decision = {
        expectedRevision: run.revision,
        attemptId: attempt.id,
        decision: "approve",
        resultDigest: attempt.resultDigest,
      };
      expect(
        (await post(path + "/decisions", { ...decision, resultDigest: "0".repeat(64) })).status,
      ).toBe(409);
      expect((await post(path + "/decisions", decision)).status).toBe(200);
      expect((await post(path + "/decisions", decision)).status).toBe(200);
      expect((await post(path + "/decisions", { ...decision, decision: "reject" })).status).toBe(
        409,
      );
    }
    await wait("completed");
    expect(run.templateName).toBe("Pipeline");
    expect(run.stages.every((stage: { state: string }) => stage.state === "accepted")).toBe(true);
    expect(
      new Set(run.stages.map((stage: { conversationId: string }) => stage.conversationId)).size,
    ).toBe(3);
    const sessions = (await (await app.request("/v1/session-bindings")).json()).sessions;
    expect(sessions).toHaveLength(3);
    for (const stage of run.stages) {
      expect(sessions).toContainEqual(
        expect.objectContaining({
          conversationId: stage.conversationId,
          threadId: stage.attempt.threadId,
          origin: "workflow",
          ownerId: run.id,
          ownerName: "run",
          stageName: stage.name,
          gateDecision: "approved",
          projectPath: run.workspacePath,
        }),
      );
    }

    expect(new Set(calls.map((call) => call.cwd)).size).toBe(3);
    expect(
      calls.every((call) => call.cwd.startsWith(root) || call.cwd.startsWith("/private" + root)),
    ).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function caseFixture(
  root: string,
  unknown = false,
  autoReworkLimit?: number,
  interruptedFirst = false,
) {
  const calls: Array<{ threadId: string; cwd: string; input: unknown }> = [];
  let threads = 0;
  const appServer = {
    async listModels() {
      return defaultModels;
    },
    async startThread() {
      return { id: `case-thread-${++threads}` };
    },
    async resumeThread() {
      return {};
    },
    async startTurn(input: { threadId: string; cwd: string; input: unknown }) {
      calls.push(input);
      if (unknown) throw new Error("Simulated transport loss after dispatch");
      return {
        id: `case-turn-${calls.length}`,
        status: { type: interruptedFirst && calls.length === 1 ? "interrupted" : "completed" },
        items: [
          { id: `reply-${calls.length}`, type: "agentMessage", text: `Candidate ${calls.length}` },
        ],
        startedAt: null,
        completedAt: null,
      } as AppServerTurn;
    },
  } as unknown as CodexAppServerClient;
  const app = createApp({ appServer, workspacePath: root });
  const post = (path: string, body: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const bot = (
    await (
      await post("/v1/bots", { name: "Worker", color: "#123456", instructions: "Fixture" })
    ).json()
  ).bot;
  const template = (
    await (
      await post("/v1/workflow/templates", {
        requestId: "case-template",
        name: "Pipeline",
        stages: ["Draft", "Finish"].map((name) => ({
          name,
          botId: bot.id,
          instructions: name,
          requireApproval: true,
          autoReworkLimit,
        })),
      })
    ).json()
  ).template;
  await post(`/v1/workflow/templates/${template.id}/publish`, { expectedRevision: 1 });
  const run = (
    await (
      await post("/v1/workflow/runs", {
        requestId: "case-run",
        templateId: template.id,
        templateVersion: 1,
        name: "run",
        workspacePath: root,
      })
    ).json()
  ).run;
  const path = `/v1/workflow/runs/${run.id}`;
  async function wait(state: string) {
    for (let i = 0; i < 100; i++) {
      const r = (await (await app.request(path)).json()).run;
      if (r.state === state) return r;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error("Run did not enter " + state);
  }
  expect(
    (await post(path + "/actions", { action: "start", expectedRevision: run.revision })).status,
  ).toBe(200);
  return { app, post, path, wait, calls };
}
it("preserves a rejected candidate and creates a fresh attempt; downstream receives only the accepted version", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-light-rework-"));
  try {
    const { app, post, path, wait, calls } = await caseFixture(root);
    let run = await wait("waiting_review");
    const first = run.stages[0].attempt;
    const reject = {
      expectedRevision: run.revision,
      attemptId: first.id,
      resultDigest: first.resultDigest,
      decision: "reject",
      reason: "Revise wording",
    };
    expect((await post(path + "/decisions", reject)).status).toBe(200);
    run = await wait("blocked");
    expect(calls).toHaveLength(1);
    expect(
      (await post(path + "/actions", { action: "retry", expectedRevision: run.revision })).status,
    ).toBe(200);
    run = await wait("waiting_review");
    const revised = run.stages[0].attempt;
    expect(revised.id).not.toBe(first.id);
    expect(revised.ordinal).toBe(2);
    expect(JSON.stringify(calls[1].input)).toContain("Revise wording");
    expect(
      (
        await post(path + "/decisions", {
          expectedRevision: run.revision,
          attemptId: first.id,
          resultDigest: first.resultDigest,
          decision: "approve",
        })
      ).status,
    ).toBe(409);
    const attempts = (
      await (await app.request(`/v1/workflow/stages/${run.stages[0].id}/attempts`)).json()
    ).attempts;
    expect(attempts).toMatchObject([
      { id: first.id, resultText: "Candidate 1", decision: "reject" },
      { id: revised.id, resultText: "Candidate 2", decision: null },
    ]);
    expect(
      (
        await post(path + "/decisions", {
          expectedRevision: run.revision,
          attemptId: revised.id,
          resultDigest: revised.resultDigest,
          decision: "approve",
        })
      ).status,
    ).toBe(200);
    run = await wait("waiting_review");
    expect(JSON.stringify(calls[2].input)).toContain("Candidate 2");
    expect(JSON.stringify(calls[2].input)).not.toContain("Candidate 1");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it("blocks uncertain submission without making another Codex Turn", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-light-unknown-"));
  try {
    const { post, path, wait, calls } = await caseFixture(root, true);
    const run = await wait("blocked");
    expect(run.stages[0].attempt).toMatchObject({
      phase: "blocked",
      threadId: "case-thread-1",
      turnId: null,
    });
    expect(run.stages[1].state).toBe("pending");
    expect(
      (await post(path + "/actions", { action: "retry", expectedRevision: run.revision })).status,
    ).toBe(409);
    expect(calls).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("runs a generic accepted-manifest fan-out through the existing BOT runtime on a deterministic AppServer fixture", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-fanout-api-"));
  try {
    let started = 0,
      active = 0,
      maxActive = 0;
    const calls: { threadId: string; cwd: string; input: unknown }[] = [];
    const turns = new Map<string, AppServerTurn>();
    const appServer = {
      async listModels() {
        return defaultModels;
      },
      async startThread() {
        return { id: "fanout-thread-" + ++started };
      },
      async resumeThread() {
        return {};
      },
      async startTurn(input: { threadId: string; cwd: string; input: unknown }) {
        calls.push(input);
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 30));
        active--;
        const turn = {
          id: "turn-" + input.threadId,
          status: { type: "completed" },
          items: [
            {
              id: "reply-" + input.threadId,
              type: "agentMessage",
              text: "result " + input.threadId,
            },
          ],
          startedAt: null,
          completedAt: null,
        } as AppServerTurn;
        turns.set(input.threadId, turn);
        return turn;
      },
      async readThread(threadId: string) {
        return { turns: [turns.get(threadId)] };
      },
    } as unknown as CodexAppServerClient;
    const app = createApp({ appServer, workspacePath: root });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const bot = (
      await (
        await post("/v1/bots", { name: "Worker", color: "#123456", instructions: "Fixture" })
      ).json()
    ).bot;
    const tRes = await post("/v1/workflow/templates", {
      requestId: "t",
      name: "Fan-out",
      stages: [
        {
          name: "Manifest",
          executorKind: "manual",
          instructions: "Manifest",
          outputFiles: ["tasks.json", "notes.md"],
          requireApproval: true,
        },
        {
          name: "Production",
          botId: bot.id,
          instructions: "Production",
          requireApproval: true,
          autoReworkLimit: 1,
          inputRefs: [],
          fanout: { sourceStageIndex: 0, manifestPath: "tasks.json", concurrencyLimit: 2 },
        },
      ],
    });
    expect(tRes.status).toBe(201);
    const t = (await tRes.json()).template;
    await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: 1 });
    let r = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "r",
          templateId: t.id,
          templateVersion: 1,
          name: "r",
          workspacePath: root,
        })
      ).json()
    ).run;
    const path = "/v1/workflow/runs/" + r.id;
    await post(path + "/actions", { action: "start", expectedRevision: r.revision });
    r = (await (await app.request(path)).json()).run;
    const file = Buffer.from(
      JSON.stringify({
        tasks: ["A", "B", "C"].map((key) => ({ key, name: key, instructions: "produce " + key })),
      }),
    ).toString("base64");
    const upload = await post(path + "/manual", {
      expectedRevision: r.revision,
      attemptId: r.stages[0].attempt.id,
      text: "",
      uploads: [
        { path: "tasks.json", base64: file },
        { path: "notes.md", base64: Buffer.from("UNSELECTED").toString("base64") },
      ],
    });
    expect(upload.status).toBe(200);
    r = (await upload.json()).run;
    const approve = async (a: any) => {
      const res = await post(path + "/decisions", {
        expectedRevision: r.revision,
        attemptId: a.id,
        resultDigest: a.resultDigest,
        decision: "approve",
      });
      expect(res.status).toBe(200);
      r = (await res.json()).run;
    };
    const manifestArtifact = r.stages[0].attempt.artifacts.find(
      (x: any) => x.path === "tasks.json",
    );
    const unselectedArtifact = r.stages[0].attempt.artifacts.find(
      (x: any) => x.path === "notes.md",
    );
    await approve(r.stages[0].attempt);
    for (let i = 0; i < 100; i++) {
      r = (await (await app.request(path)).json()).run;
      if (r.stages[1].tasks?.every((t: any) => t.state === "waiting_review")) break;
      await new Promise((x) => setTimeout(x, 30));
    }
    expect(r.stages[1].tasks.map((t: any) => t.state)).toEqual([
      "waiting_review",
      "waiting_review",
      "waiting_review",
    ]);
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(JSON.stringify(call.input)).toContain(manifestArtifact.sha256);
      expect(JSON.stringify(call.input)).not.toContain(unselectedArtifact.sha256);
    }
    expect(maxActive).toBe(2);
    expect(new Set(calls.map((c) => c.threadId)).size).toBe(3);
    expect(new Set(calls.map((c) => c.cwd)).size).toBe(3);
    const firstTasks = r.stages[1].tasks;
    const rejectTask = await post(path + "/decisions", {
      expectedRevision: r.revision,
      attemptId: firstTasks[1].attempt.id,
      resultDigest: firstTasks[1].attempt.resultDigest,
      decision: "reject",
      reason: "Improve only B",
    });
    expect(rejectTask.status).toBe(200);
    for (let i = 0; i < 100; i++) {
      r = (await (await app.request(path)).json()).run;
      if (
        r.stages[1].tasks.every((t: any) => t.state === "waiting_review") &&
        r.stages[1].tasks[1].attempt.id !== firstTasks[1].attempt.id
      )
        break;
      await new Promise((x) => setTimeout(x, 30));
    }
    expect(calls).toHaveLength(4);
    expect(r.stages[1].tasks[0].attempt.id).toBe(firstTasks[0].attempt.id);
    expect(r.stages[1].tasks[2].attempt.id).toBe(firstTasks[2].attempt.id);
    for (const task of r.stages[1].tasks) await approve(task.attempt);
    expect(r.state).toBe("waiting_review");
    expect(r.stages[1].attempt.executorKind).toBe("aggregate");
    const initialTasks = r.stages[1].tasks;
    const rejectedAggregate = r.stages[1].attempt;
    const rejectAggregate = async () => {
      const a = r.stages[1].attempt;
      const res = await post(path + "/decisions", {
        expectedRevision: r.revision,
        attemptId: a.id,
        resultDigest: a.resultDigest,
        decision: "reject",
        reason: "Rework only selected task",
      });
      expect(res.status).toBe(200);
      r = (await res.json()).run;
    };
    await rejectAggregate();
    const rework = await post(path + "/actions", {
      action: "rework-task",
      taskId: initialTasks[0].id,
      expectedRevision: r.revision,
    });
    expect(rework.status).toBe(200);
    for (let i = 0; i < 100; i++) {
      r = (await (await app.request(path)).json()).run;
      if (r.stages[1].tasks[0].state === "waiting_review") break;
      await new Promise((x) => setTimeout(x, 30));
    }
    expect(r.stages[1].tasks[0].attempt.id).not.toBe(initialTasks[0].attempt.id);
    expect(r.stages[1].tasks[1].attempt.id).toBe(initialTasks[1].attempt.id);
    expect(r.stages[1].tasks[2].attempt.id).toBe(initialTasks[2].attempt.id);
    expect(calls).toHaveLength(5);
    await approve(r.stages[1].tasks[0].attempt);
    expect(r.stages[1].attempt.id).not.toBe(rejectedAggregate.id);
    const rejectedSecond = r.stages[1].attempt;
    await rejectAggregate();
    const rebuilt = await post(path + "/actions", {
      action: "retry",
      expectedRevision: r.revision,
    });
    expect(rebuilt.status).toBe(200);
    r = (await rebuilt.json()).run;
    expect(r.stages[1].attempt.id).not.toBe(rejectedSecond.id);
    expect(r.stages[1].attempt.resultDigest).toBe(rejectedSecond.resultDigest);
    expect(calls).toHaveLength(5);
    await approve(r.stages[1].attempt);
    expect(r.state).toBe("completed");
    const bindings = (await (await app.request("/v1/session-bindings")).json()).sessions;
    expect(bindings).toHaveLength(5);
    expect(bindings.map((b: any) => b.taskKey).sort()).toEqual(["A", "A", "B", "B", "C"]);
    expect(
      bindings.find((b: any) => b.threadId === firstTasks[1].attempt.threadId)?.gateDecision,
    ).toBe("rejected");
    expect(
      bindings.find((b: any) => b.threadId === r.stages[1].tasks[1].attempt.threadId)?.gateDecision,
    ).toBe("approved");

    const oldTasks = r.stages[1].tasks;
    const oldAggregate = r.stages[1].attempt;
    const preview = await (await app.request(path + "/revision-preview/" + r.stages[0].id)).json();
    const revised = await post(path + "/revise", {
      stageId: preview.stageId,
      expectedRevision: preview.expectedRevision,
      note: "Revise manifest",
    });
    expect(revised.status).toBe(200);
    r = (await revised.json()).run;
    expect(r.stages[1].attempt).toBeNull();
    const newFile = Buffer.from(
      JSON.stringify({
        tasks: ["C", "A", "D"].map((key) => ({ key, name: key, instructions: "new " + key })),
      }),
    ).toString("base64");
    const uploaded = await post(path + "/manual", {
      expectedRevision: r.revision,
      attemptId: r.stages[0].attempt.id,
      text: "",
      uploads: [
        { path: "tasks.json", base64: newFile },
        { path: "notes.md", base64: Buffer.from("UNSELECTED-v2").toString("base64") },
      ],
    });
    expect(uploaded.status).toBe(200);
    r = (await uploaded.json()).run;
    await approve(r.stages[0].attempt);
    for (let i = 0; i < 100; i++) {
      r = (await (await app.request(path)).json()).run;
      if (r.stages[1].tasks?.every((t: any) => t.state === "waiting_review")) break;
      await new Promise((x) => setTimeout(x, 30));
    }
    expect(r.stages[1].tasks.map((t: any) => t.key)).toEqual(["C", "A", "D"]);
    expect(r.stages[1].tasks[0].id).toBe(oldTasks.find((t: any) => t.key === "C").id);
    expect(r.stages[1].tasks[1].id).toBe(oldTasks.find((t: any) => t.key === "A").id);
    expect(r.stages[1].tasks[0].attempt.id).not.toBe(
      oldTasks.find((t: any) => t.key === "C").attempt.id,
    );
    const history = (
      await (await app.request("/v1/workflow/stages/" + r.stages[1].id + "/attempts")).json()
    ).attempts;
    expect(history.find((a: any) => a.id === oldAggregate.id)).toMatchObject({
      executorKind: "aggregate",
      supersededAt: expect.any(String),
    });
    for (const task of oldTasks)
      expect(history.find((a: any) => a.id === task.attempt.id).supersededAt).toBeTruthy();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("automatically retries an explicitly rejected terminal candidate exactly to its configured limit and retains history", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-auto-rework-"));
  try {
    const { app, post, path, wait, calls } = await caseFixture(root, false, 1);
    let r = await wait("waiting_review");
    const first = r.stages[0].attempt;
    const reject = {
      expectedRevision: r.revision,
      attemptId: first.id,
      resultDigest: first.resultDigest,
      decision: "reject",
      reason: "Improve output",
    };
    expect((await post(path + "/decisions", { ...reject, reason: "" })).status).toBe(409);
    expect((await post(path + "/decisions", reject)).status).toBe(200);
    r = await wait("waiting_review");
    expect(r.stages[0].attempt.id).not.toBe(first.id);
    expect(r.stages[0].attempt.threadId).not.toBe(first.threadId);
    expect(calls).toHaveLength(2);
    expect((await post(path + "/decisions", reject)).status).toBe(200);
    expect(calls).toHaveLength(2);
    const second = r.stages[0].attempt;
    expect(
      (
        await post(path + "/decisions", {
          expectedRevision: r.revision,
          attemptId: second.id,
          resultDigest: second.resultDigest,
          decision: "reject",
          reason: "Still inadequate",
        })
      ).status,
    ).toBe(200);
    r = await wait("blocked");
    expect(calls).toHaveLength(2);
    expect(r.stages[1].attempt).toBeNull();
    const history = (
      await (await app.request("/v1/workflow/stages/" + r.stages[0].id + "/attempts")).json()
    ).attempts;
    expect(history.map((a: any) => a.decision)).toEqual(["reject", "reject"]);
    const events = (await (await app.request(path + "/events")).json()).events;
    expect(events.filter((e: any) => e.type === "auto_rework")).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("shares one native session across independently submitted and approved serial tasks", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-shared-task-api-"));
  try {
    let started = 0,
      active = 0,
      maxActive = 0;
    const calls: { threadId: string; cwd: string; input: unknown }[] = [];
    const turns = new Map<string, AppServerTurn>();
    let currentKey = "A";
    const appServer = {
      async listModels() {
        return defaultModels;
      },
      async startThread() {
        return { id: "fanout-thread-" + ++started };
      },
      async resumeThread() {
        return {};
      },
      async startTurn(input: { threadId: string; cwd: string; input: unknown }) {
        calls.push(input);
        const body = JSON.stringify(input.input);
        if (body.includes("Stable task key: A")) currentKey = "A";
        if (body.includes("Stable task key: B")) currentKey = "B";
        await writeFile(join(input.cwd, currentKey + ".md"), "revision " + calls.length);
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 30));
        active--;
        const turn = {
          id: "turn-" + calls.length,
          status: { type: "completed" },
          items: [
            {
              id: "reply-" + calls.length,
              type: "agentMessage",
              text: "result " + input.threadId,
            },
          ],
          startedAt: null,
          completedAt: null,
        } as AppServerTurn;
        turns.set(input.threadId, turn);
        return turn;
      },
      async readThread(threadId: string) {
        return { turns: [turns.get(threadId)] };
      },
    } as unknown as CodexAppServerClient;
    const app = createApp({ appServer, workspacePath: root });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const bot = (
      await (
        await post("/v1/bots", { name: "Worker", color: "#123456", instructions: "Fixture" })
      ).json()
    ).bot;
    const tRes = await post("/v1/workflow/templates", {
      requestId: "t",
      name: "Fan-out",
      stages: [
        {
          name: "Manifest",
          executorKind: "manual",
          instructions: "Manifest",
          outputFiles: ["tasks.json", "notes.md"],
          requireApproval: true,
        },
        {
          name: "Production",
          botId: bot.id,
          instructions: "Production",
          requireApproval: true,
          autoReworkLimit: 1,
          inputRefs: [],
          fanout: {
            sourceStageIndex: 0,
            manifestPath: "tasks.json",
            concurrencyLimit: 1,
            sessionMode: "shared",
          },
        },
      ],
    });
    expect(tRes.status).toBe(201);
    const t = (await tRes.json()).template;
    await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: 1 });
    let r = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "r",
          templateId: t.id,
          templateVersion: 1,
          name: "r",
          workspacePath: root,
        })
      ).json()
    ).run;
    const path = "/v1/workflow/runs/" + r.id;
    await post(path + "/actions", { action: "start", expectedRevision: r.revision });
    r = (await (await app.request(path)).json()).run;
    const file = Buffer.from(
      JSON.stringify({
        tasks: ["A", "B"].map((key) => ({
          key,
          name: key,
          instructions: "produce " + key,
          outputFiles: [key + ".md"],
        })),
      }),
    ).toString("base64");
    const upload = await post(path + "/manual", {
      expectedRevision: r.revision,
      attemptId: r.stages[0].attempt.id,
      text: "",
      uploads: [
        { path: "tasks.json", base64: file },
        { path: "notes.md", base64: Buffer.from("UNSELECTED").toString("base64") },
      ],
    });
    expect(upload.status).toBe(200);
    r = (await upload.json()).run;
    const approve = async (a: any) => {
      const res = await post(path + "/decisions", {
        expectedRevision: r.revision,
        attemptId: a.id,
        resultDigest: a.resultDigest,
        decision: "approve",
      });
      expect(res.status).toBe(200);
      r = (await res.json()).run;
    };
    const wait = async (state: string, index: number) => {
      for (let i = 0; i < 100; i++) {
        r = (await (await app.request(path)).json()).run;
        if (r.stages[1].tasks?.[index]?.state === state) return;
        await new Promise((x) => setTimeout(x, 30));
      }
      throw Error("Expected task " + index + " " + state + " got " + JSON.stringify(r.stages[1]));
    };
    await approve(r.stages[0].attempt);
    await wait("waiting_collaboration", 0);
    const cid = r.stages[1].conversationId;
    expect(cid).toBeTruthy();
    expect(r.stages[1].tasks[1].state).toBe("pending");
    expect(calls).toHaveLength(1);
    const submit = async (index: number) => {
      const a = r.stages[1].tasks[index].attempt;
      expect(
        (
          await post("/v1/workflow/attempts/" + a.id + "/submit-collaboration", {
            conversationId: cid,
            expectedTurnId: a.turnId,
          })
        ).status,
      ).toBe(200);
      await wait("waiting_review", index);
    };
    expect(
      (
        await post("/v1/bot-conversations/" + cid + "/messages", {
          requestId: "clarify-a",
          text: "Improve A",
        })
      ).status,
    ).toBe(201);
    await wait("waiting_collaboration", 0);
    await submit(0);
    const original = r.stages[1].tasks[0].attempt;
    expect(calls).toHaveLength(2);
    expect(
      (
        await post(path + "/actions", {
          action: "return-collaboration",
          expectedRevision: r.revision,
          taskId: r.stages[1].tasks[0].id,
        })
      ).status,
    ).toBe(200);
    await wait("waiting_collaboration", 0);
    expect(r.stages[1].tasks[0].attempt.id).not.toBe(original.id);
    expect(
      (
        await post("/v1/bot-conversations/" + cid + "/messages", {
          requestId: "revise-a",
          text: "Revise A",
        })
      ).status,
    ).toBe(201);
    await wait("waiting_collaboration", 0);
    await submit(0);
    const a = r.stages[1].tasks[0].attempt;
    expect(calls).toHaveLength(3);
    expect(r.stages[1].tasks[1].state).toBe("pending");
    expect(a.artifacts.map((x: any) => x.path)).toEqual(["A.md"]);
    await approve(a);
    await wait("waiting_collaboration", 1);
    expect(r.stages[1].conversationId).toBe(cid);
    expect(r.stages[1].tasks[0].attempt.resultDigest).toBe(a.resultDigest);
    expect(r.stages[1].tasks[0].state).toBe("accepted");
    expect(r.stages[1].tasks[1].conversationId).toBe(cid);
    expect(started).toBe(1);
    expect(new Set(calls.map((c) => c.threadId)).size).toBe(1);
    expect(new Set(calls.map((c) => c.cwd)).size).toBe(1);
    expect(
      (await post(path + "/actions", { action: "pause", expectedRevision: r.revision })).status,
    ).toBe(200);
    r = (await (await app.request(path)).json()).run;
    expect(r.state).toBe("paused");
    expect(
      (await post(path + "/actions", { action: "resume", expectedRevision: r.revision })).status,
    ).toBe(200);
    await wait("waiting_collaboration", 1);
    await submit(1);
    const b1 = r.stages[1].tasks[1].attempt;
    expect(b1.artifacts.map((x: any) => x.path)).toEqual(["B.md"]);
    expect(
      (
        await post(path + "/decisions", {
          expectedRevision: r.revision,
          attemptId: b1.id,
          resultDigest: b1.resultDigest,
          decision: "reject",
          reason: "Fix B",
        })
      ).status,
    ).toBe(200);
    await wait("waiting_collaboration", 1);
    expect(r.stages[1].tasks[1].attempt.id).not.toBe(b1.id);
    expect(r.stages[1].conversationId).toBe(cid);
    expect(started).toBe(1);
    await submit(1);
    await approve(r.stages[1].tasks[1].attempt);
    expect(r.state).toBe("waiting_review");
    expect(r.stages[1].attempt.executorKind).toBe("aggregate");
    await approve(r.stages[1].attempt);
    expect(r.state).toBe("completed");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("does not interrupt a long Workflow Turn at the standalone BOT deadline", async () => {
  const { shouldInterruptTimedOutBot } = await import("../src/bot-runtime.js");
  expect(shouldInterruptTimedOutBot(600001, true)).toBe(false);
  expect(shouldInterruptTimedOutBot(600001, false)).toBe(true);
  expect(shouldInterruptTimedOutBot(599999, false)).toBe(false);
});
it("reuses the verified terminated native thread when retrying a failed stage", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-recover-native-"));
  try {
    const { post, path, wait, calls } = await caseFixture(root, false, undefined, true);
    let r = await wait("blocked");
    const before = r.stages[0];
    expect(before.state).toBe("failed");
    expect(before.attempt.phase).toBe("terminal");
    expect(
      (await post(path + "/actions", { action: "retry", expectedRevision: r.revision })).status,
    ).toBe(200);
    r = await wait("waiting_review");
    expect(r.stages[0].conversationId).toBe(before.conversationId);
    expect(r.stages[0].attempt.threadId).toBe(before.attempt.threadId);
    expect(r.stages[0].attempt.turnId).not.toBe(before.attempt.turnId);
    expect(r.stages[0].attempt.id).not.toBe(before.attempt.id);
    expect(calls[1].cwd).toBe(calls[0].cwd);
    expect(r.stages[1].state).toBe("pending");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
