import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { CodexAppServerClient } from "../src/app-server.js";
it("uses a different real-runtime Reviewer session bound to the candidate digest before human approval", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-reviewer-"));
  const result = "Producer result",
    digest = createHash("sha256").update(result).digest("hex");
  let thread = 0,
    calls = 0;
  const turns = new Map();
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
      return { id: "thread-" + ++thread };
    },
    async resumeThread() {
      return {};
    },
    async startTurn(input: { threadId: string; input: unknown }) {
      calls++;
      const text =
        calls === 1
          ? result
          : JSON.stringify({
              artifactDigest: digest,
              decision: "pass",
              reason: "Verified fixture",
            });
      if (calls === 2) {
        expect(JSON.stringify(input.input)).toContain(digest);
        expect(JSON.stringify(input.input)).toContain(result);
      }
      const t = {
        id: "turn-" + calls,
        status: { type: "completed" },
        items: [{ id: "i", type: "agentMessage", text }],
      };
      turns.set(input.threadId, t);
      return t;
    },
    async readThread(id: string) {
      return { turns: [turns.get(id)] };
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
    const a = (
      await (
        await post("/v1/bots", { name: "Producer", color: "#123456", instructions: "" })
      ).json()
    ).bot;
    const b = (
      await (
        await post("/v1/bots", { name: "Reviewer", color: "#123456", instructions: "" })
      ).json()
    ).bot;
    const stage = {
      name: "Test",
      botId: a.id,
      instructions: "Produce",
      requireApproval: true,
      reviewer: { botId: b.id, criteria: "Check" },
    };
    expect(
      (
        await post("/v1/workflow/templates", {
          requestId: "bad",
          name: "Bad",
          stages: [{ ...stage, reviewer: { ...stage.reviewer, botId: a.id } }],
        })
      ).status,
    ).toBe(409);
    const t = (
      await (
        await post("/v1/workflow/templates", { requestId: "t", name: "T", stages: [stage] })
      ).json()
    ).template;
    await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: 1 });
    let run = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "r",
          templateId: t.id,
          templateVersion: 1,
          name: "R",
          workspacePath: root,
        })
      ).json()
    ).run;
    const path = "/v1/workflow/runs/" + run.id;
    await post(path + "/actions", { action: "start", expectedRevision: run.revision });
    for (let i = 0; i < 100; i++) {
      run = (await (await app.request(path)).json()).run;
      if (run.state === "waiting_review") break;
      await new Promise((r) => setTimeout(r, 30));
    }
    const attempt = run.stages[0].attempt;
    expect(run.state).toBe("waiting_review");
    expect(calls).toBe(2);
    expect(attempt.review).toMatchObject({
      decision: "pass",
      targetDigest: digest,
      threadId: "thread-2",
      turnId: "turn-2",
    });
    expect(attempt.threadId).toBe("thread-1");
    expect(attempt.review.conversationId).not.toBe(run.stages[0].conversationId);
    expect(
      (
        await post("/v1/bot-conversations/" + attempt.review.conversationId + "/messages", {
          requestId: "bypass",
          text: "untracked",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await post(path + "/decisions", {
          expectedRevision: run.revision,
          attemptId: attempt.id,
          resultDigest: attempt.resultDigest,
          decision: "approve",
        })
      ).status,
    ).toBe(200);
    expect((await (await app.request(path)).json()).run.state).toBe("completed");
    for (const threadId of [attempt.threadId, attempt.review.threadId]) {
      const rejected = await post("/v1/threads/" + threadId + "/name", { title: "bypass" });
      expect(rejected.status).toBe(409);
      expect(await rejected.json()).toMatchObject({ error: { code: "workflow_owned" } });
    }
    expect(calls).toBe(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.each(["wrong-digest", "explicit-fail", "recover", "cancel"])(
  "keeps independent review gate correct for %s",
  async (mode) => {
    const { createBotStore } = await import("../src/bot-store.js");
    const store = await createBotStore(":memory:"),
      w = store.workflow;
    const a = await store.createBot({
      name: "A",
      color: "#123456",
      instructions: "",
      runtimeMode: "default",
    });
    const b = await store.createBot({
      name: "B",
      color: "#123456",
      instructions: "",
      runtimeMode: "default",
    });
    const t = await w.createTemplate({
      requestId: "t",
      name: "T",
      stages: [
        {
          name: "S",
          botId: a.id,
          instructions: "produce",
          reviewer: { botId: b.id, criteria: "Check" },
          requireApproval: true,
        },
        {
          name: "Downstream",
          executorKind: "manual",
          instructions: "must not start before gate passes",
          requireApproval: true,
        },
      ],
    });
    await w.publishTemplate(t.id, t.revision);
    const r = await w.createRun({
      requestId: "r",
      templateId: t.id,
      templateVersion: 1,
      name: "R",
      workspacePath: "/tmp",
    });
    const p = (await w.startRun(r.id, r.revision))!;
    const c = await store.createConversation(
      { kind: "direct", botId: a.id, workspacePath: "/tmp" },
      p.conversationId,
    );
    const m = await store.appendUserWithReplies({
      conversationId: c.id,
      content: "P",
      requestId: p.id,
      botIds: [a.id],
    });
    await w.attachReply(p.id, c.id, m.replies[0]!.id);
    await w.markSending(p.id, "producer-thread");
    await w.markStarted(p.id, "producer-thread", "producer-turn");
    await store.completeMessage(m.replies[0]!.id, "candidate", "completed");
    const v = (await w.finishAttempt(p.id, "producer-thread", "producer-turn", "completed"))!;
    expect(v.kind).toBe("reviewer");
    expect(v.bot.id).toBe(b.id);
    const rc = await store.createConversation(
      { kind: "direct", botId: b.id, workspacePath: "/tmp" },
      v.conversationId,
    );
    const rm = await store.appendUserWithReplies({
      conversationId: rc.id,
      content: "R",
      requestId: v.id,
      botIds: [b.id],
    });
    await w.attachReviewReply(v.id, rc.id, rm.replies[0]!.id);
    await w.markReviewSending(v.id, "reviewer-thread");
    await w.markReviewStarted(v.id, "reviewer-thread", "reviewer-turn");
    let run = (await w.getRun(r.id))!;
    const dg = run.stages[0]!.attempt!.resultDigest!;
    const decision = {
      expectedRevision: run.revision,
      attemptId: p.id,
      resultDigest: dg,
      decision: "approve" as const,
    };
    await expect(w.decide(r.id, decision)).rejects.toThrow();
    const verdict = JSON.stringify({
      artifactDigest: mode === "wrong-digest" ? "0".repeat(64) : dg,
      decision: mode === "explicit-fail" ? "fail" : "pass",
      reason: mode === "explicit-fail" ? "candidate needs correction" : "candidate checked",
    });
    if (mode === "cancel") {
      expect(await w.cancelRun(r.id, run.revision)).toMatchObject({
        threadId: "reviewer-thread",
        turnId: "reviewer-turn",
      });
      await store.completeMessage(rm.replies[0]!.id, verdict, "completed");
      await w.finishReview(v.id, "reviewer-thread", "reviewer-turn", "completed");
      expect((await w.getRun(r.id))?.state).toBe("cancelled");
    } else if (mode === "recover") {
      await w.settleReview(v.id, "disconnect");
      run = (await w.getRun(r.id))!;
      const receipt = await w.reconciliationReceipt(r.id, run.revision);
      expect(receipt).toMatchObject({
        kind: "reviewer",
        threadId: "reviewer-thread",
        turnId: "reviewer-turn",
      });
      await w.reconcileReview(r.id, run.revision, receipt, "completed", verdict);
      expect((await w.getRun(r.id))?.state).toBe("waiting_review");
    } else {
      await store.completeMessage(rm.replies[0]!.id, verdict, "completed");
      await w.finishReview(v.id, "reviewer-thread", "reviewer-turn", "completed");
      run = (await w.getRun(r.id))!;
      expect(run.state).toBe("blocked");
      expect(run.stages[0]?.state).toBe("rejected");
      expect(run.stages[1]?.state).toBe("pending");
      expect(run.stages[1]?.attempt).toBeNull();
      if (mode === "explicit-fail") {
        expect(run.stages[0]?.attempt?.review).toMatchObject({
          targetDigest: dg,
          decision: "fail",
          reason: "candidate needs correction",
          threadId: "reviewer-thread",
          turnId: "reviewer-turn",
        });
        expect(run.stages[0]?.attempt).toMatchObject({
          id: p.id,
          decision: "reject",
          resultDigest: dg,
        });
        await expect(
          w.decide(r.id, { ...decision, expectedRevision: run.revision }),
        ).rejects.toThrow("Review decision already recorded.");
      }
      const retry = await w.retryStage(r.id, run.revision);
      expect(retry?.kind).toBe("producer");
      expect(retry?.id).not.toBe(p.id);
      expect((await w.getRun(r.id))?.stages[1]?.attempt).toBeNull();
    }
  },
);
