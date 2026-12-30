import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CodexAppServerClient } from "../src/app-server.js";
it.each([false, true])(
  "supports Manual and native Script with exact input and explicit approval (selected = %s)",
  async (selected) => {
    const root = await mkdtemp(join(tmpdir(), "relay-nonagent-"));
    let calls = 0;
    const appServer = {
      async executeCommand(params: unknown) {
        calls++;
        const inputFiles = JSON.parse(
          (params as { env: { WORKFLOW_INPUT_MANIFEST: string } }).env.WORKFLOW_INPUT_MANIFEST,
        );
        expect(inputFiles.map((a: { path: string }) => a.path)).toEqual(
          selected ? ["report.md"] : ["report.md", "notes.md"],
        );
        expect(inputFiles.every((a: { sha256: string }) => /^[a-f0-9]{64}$/.test(a.sha256))).toBe(
          true,
        );
        expect(params).toMatchObject({
          command: ["/usr/bin/printf", "SCRIPT-OK"],
          cwd: expect.any(String),
          sandboxPolicy: { type: "workspaceWrite", networkAccess: false },
        });
        return { exitCode: 0, stdout: "SCRIPT-OK", stderr: "" };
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
      const t = await post("/v1/workflow/templates", {
        requestId: "t",
        name: "Nonagent",
        stages: [
          {
            name: "Manual",
            executorKind: "manual",
            instructions: "Submit note",
            outputFiles: ["report.md", "notes.md"],
            requireApproval: true,
          },
          {
            name: "Script",
            executorKind: "script",
            instructions: "Run approved command",
            ...(selected ? { inputRefs: [{ sourceStageIndex: 0, path: "report.md" }] } : {}),
            script: { command: ["/usr/bin/printf", "SCRIPT-OK"], timeoutMs: 5000 },
            requireApproval: true,
          },
        ],
      });
      const invalid = await post("/v1/workflow/templates", {
        requestId: "invalid-contract",
        name: "Invalid",
        stages: [
          {
            name: "Script",
            executorKind: "script",
            instructions: "Command",
            script: {
              command: ["/usr/bin/printf", "different"],
              timeoutMs: 5000,
              contractId: "0".repeat(64),
            },
            requireApproval: true,
          },
        ],
      });
      expect(invalid.status).toBe(409);
      expect(t.status).toBe(201);
      const tpl = (await t.json()).template;
      await post("/v1/workflow/templates/" + tpl.id + "/publish", { expectedRevision: 1 });
      let r = (
        await (
          await post("/v1/workflow/runs", {
            requestId: "r",
            templateId: tpl.id,
            templateVersion: 1,
            name: "R",
            workspacePath: root,
          })
        ).json()
      ).run;
      const path = "/v1/workflow/runs/" + r.id;
      await post(path + "/actions", { action: "start", expectedRevision: r.revision });
      const read = async () => {
        r = (await (await app.request(path)).json()).run;
      };
      await read();
      expect(r.state).toBe("waiting_manual");
      expect(r.stages[0].conversationId).toBeNull();
      const m = r.stages[0].attempt;
      expect(
        (
          await post(path + "/manual", {
            expectedRevision: r.revision,
            attemptId: m.id,
            text: "Human note",
            uploads: ["report.md", "notes.md"].map((path) => ({
              path,
              base64: Buffer.from(path).toString("base64"),
            })),
          })
        ).status,
      ).toBe(200);
      await read();
      expect(r.state).toBe("waiting_review");
      expect(r.stages[0].attempt.resultText).toBe("Human note");
      await post(path + "/decisions", {
        expectedRevision: r.revision,
        attemptId: m.id,
        resultDigest: r.stages[0].attempt.resultDigest,
        decision: "approve",
      });
      await read();
      expect(r.state).toBe("waiting_script");
      expect(calls).toBe(0);
      expect(r.stages[1].conversationId).toBeNull();
      const contractId = r.stages[1].script.contractId;
      expect(contractId).toMatch(/^[a-f0-9]{64}$/);
      const revision = r.revision;
      expect(
        (await post(path + "/actions", { action: "execute-script", expectedRevision: revision }))
          .status,
      ).toBe(200);
      for (let i = 0; i < 80; i++) {
        await read();
        if (r.state === "waiting_review") break;
        await new Promise((x) => setTimeout(x, 20));
      }
      expect(r.stages[1].attempt.resultText).toBe("SCRIPT-OK");
      expect(r.stages[1].attempt.scriptContractId).toBe(contractId);
      expect(calls).toBe(1);
      expect(
        (await post(path + "/actions", { action: "execute-script", expectedRevision: revision }))
          .status,
      ).toBe(409);
      expect(
        (await (await app.request("/v1/bot-conversations")).json()).conversations,
      ).toHaveLength(0);
      expect((await (await app.request("/v1/session-bindings")).json()).sessions).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

it("keeps a Script cancel pending until original command execution returns terminal evidence; no downstream task starts", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-script-cancel-"));
  try {
    let id = "",
      termination = "",
      resolve!: (r: { exitCode: number; stdout: string; stderr: string }) => void;
    const appServer = {
      async executeCommand(input: { processId: string; timeoutMs: number }) {
        id = input.processId;
        expect(input.timeoutMs).toBe(2000);
        return new Promise((r) => {
          resolve = r;
        });
      },
      async terminateCommand(processId: string) {
        termination = processId;
      },
    } as unknown as CodexAppServerClient;
    const app = createApp({ appServer, workspacePath: root });
    const post = (route: string, data: unknown) =>
      app.request(route, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      });
    const t = (
      await (
        await post("/v1/workflow/templates", {
          requestId: "t",
          name: "Cancel",
          stages: [
            {
              name: "Script",
              executorKind: "script",
              script: { command: ["/usr/bin/printf", "fixture"], timeoutMs: 2000 },
              instructions: "script",
              requireApproval: true,
            },
            { name: "Manual", executorKind: "manual", instructions: "next", requireApproval: true },
          ],
        })
      ).json()
    ).template;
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
    const read = async () => {
      r = (await (await app.request(path)).json()).run;
    };
    await post(path + "/actions", { action: "start", expectedRevision: r.revision });
    await read();
    await post(path + "/actions", { action: "execute-script", expectedRevision: r.revision });
    for (let i = 0; i < 100 && !id; i++) await new Promise((x) => setTimeout(x, 5));
    expect(id).toBeTruthy();
    await read();
    expect(
      (await post(path + "/actions", { action: "cancel", expectedRevision: r.revision })).status,
    ).toBe(200);
    expect(termination).toBe(id);
    await read();
    expect(r.state).toBe("cancel_requested");
    expect(r.stages[1].attempt).toBeNull();
    resolve({ exitCode: 130, stdout: "", stderr: "interrupted" });
    for (let i = 0; i < 100; i++) {
      await read();
      if (r.state === "cancelled") break;
      await new Promise((x) => setTimeout(x, 10));
    }
    expect(r.state).toBe("cancelled");
    expect(r.stages[1].attempt).toBeNull();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
