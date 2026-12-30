import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { CodexAppServerClient } from "../src/app-server.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

it.each(["same", "opposite"] as const)(
  "serializes concurrent human gates (%s decisions) and hands off at most once",
  async (mode) => {
    const root = await mkdtemp(join(tmpdir(), "relay-review-race-"));
    try {
      const app = createApp({ appServer: {} as CodexAppServerClient, workspacePath: root });
      const post = (path: string, data: unknown) =>
        app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(data),
        });
      const stages = ["Collect", "Next"].map((name) => ({
        name,
        executorKind: "manual",
        instructions: name,
        requireApproval: true,
      }));
      const t = (
        await (
          await post("/v1/workflow/templates", { requestId: "t", name: "Race", stages })
        ).json()
      ).template;
      expect(
        (await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: 1 })).status,
      ).toBe(200);
      let run = (
        await (
          await post("/v1/workflow/runs", {
            requestId: "r",
            templateId: t.id,
            templateVersion: 1,
            name: "Race",
            workspacePath: root,
          })
        ).json()
      ).run;
      const path = "/v1/workflow/runs/" + run.id;
      run = (
        await (
          await post(path + "/actions", { expectedRevision: run.revision, action: "start" })
        ).json()
      ).run;
      run = (
        await (
          await post(path + "/manual", {
            expectedRevision: run.revision,
            attemptId: run.stages[0].attempt.id,
            text: "candidate",
          })
        ).json()
      ).run;
      const approve = {
        expectedRevision: run.revision,
        attemptId: run.stages[0].attempt.id,
        resultDigest: run.stages[0].attempt.resultDigest,
        decision: "approve",
      };
      const other =
        mode === "same" ? approve : { ...approve, decision: "reject", reason: "needs revision" };
      const responses = await Promise.all([
        post(path + "/decisions", approve),
        post(path + "/decisions", other),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual(
        mode === "same" ? [200, 200] : [200, 409],
      );
      const recorded = (await (await app.request(path)).json()).run;
      const stage1 = recorded.stages[0],
        stage2 = recorded.stages[1];
      expect(stage1.attempt.id).toBe(approve.attemptId);
      expect(stage1.attempt.resultDigest).toBe(approve.resultDigest);
      const events = (await (await app.request(path + "/events")).json()).events;
      expect(
        events.filter(
          (event: { type: string; attemptId: string }) =>
            event.type === "human_decision" && event.attemptId === approve.attemptId,
        ),
      ).toHaveLength(1);
      const history = (
        await (await app.request("/v1/workflow/stages/" + stage2.id + "/attempts")).json()
      ).attempts;
      const approved = responses[0]!.status === 200;
      expect(stage1.attempt.decision).toBe(approved ? "approve" : "reject");
      expect(recorded.state).toBe(approved ? "waiting_manual" : "blocked");
      expect(Boolean(stage2.attempt)).toBe(approved);
      expect(history).toHaveLength(approved ? 1 : 0);
      expect(history[0]?.id ?? null).toBe(stage2.attempt?.id ?? null);
      expect(
        (await (await app.request("/v1/workflow/stages/" + stage1.id + "/attempts")).json())
          .attempts,
      ).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
