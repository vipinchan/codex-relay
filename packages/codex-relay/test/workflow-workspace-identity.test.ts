import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { CodexAppServerClient } from "../src/app-server.js";
import { mkdtemp, mkdir, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
it("detects a directory replacement at the same path before confirming or starting a Workflow", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-workspace-id-")),
    path = join(root, "workspace");
  try {
    await mkdir(path);
    const app = createApp({ appServer: {} as CodexAppServerClient, workspacePath: root });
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
          name: "Test",
          stages: [
            { name: "Manual", executorKind: "manual", instructions: "note", requireApproval: true },
          ],
        })
      ).json()
    ).template;
    await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: 1 });
    const input = {
      kind: "pipeline",
      templateId: t.id,
      templateVersion: 1,
      name: "r",
      workspacePath: path,
    };
    const checked = await (await post("/v1/workflow/preflight", input)).json();
    expect(checked.workspaceIdentity).toMatch(/^[a-f0-9]{64}$/);
    await rename(path, join(root, "original"));
    await mkdir(path);
    const { kind, ...draft } = input;
    expect(
      (
        await post("/v1/workflow/runs", {
          ...draft,
          requestId: "r",
          preflightDigest: checked.digest,
        })
      ).status,
    ).toBe(409);
    const checked2 = await (await post("/v1/workflow/preflight", input)).json();
    expect(checked2.workspaceIdentity).not.toBe(checked.workspaceIdentity);
    const r = (
      await (
        await post("/v1/workflow/runs", {
          ...draft,
          requestId: "r",
          preflightDigest: checked2.digest,
        })
      ).json()
    ).run;
    await rename(path, join(root, "second"));
    await mkdir(path);
    expect(
      (
        await post("/v1/workflow/runs/" + r.id + "/actions", {
          action: "start",
          expectedRevision: r.revision,
        })
      ).status,
    ).toBe(409);
    expect((await (await app.request("/v1/workflow/runs/" + r.id)).json()).run.state).toBe("draft");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it("blocks a Group instance message after the configured directory was replaced", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-group-id-")),
    path = join(root, "workspace");
  try {
    await mkdir(path);
    const app = createApp({ appServer: null, workspacePath: root });
    const post = (route: string, data: unknown) =>
      app.request(route, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      });
    const bot = (
      await (await post("/v1/bots", { name: "Worker", color: "#123456", instructions: "" })).json()
    ).bot;
    const t = (
      await (
        await post("/v1/workflow/group-templates", {
          requestId: "t",
          name: "Group",
          botIds: [bot.id],
          defaultBotId: bot.id,
        })
      ).json()
    ).template;
    await post("/v1/workflow/group-templates/" + t.id + "/publish", { expectedRevision: 1 });
    const r = (
      await (
        await post("/v1/workflow/group-instances", {
          requestId: "r",
          templateId: t.id,
          templateVersion: 1,
          name: "g",
          workspacePath: path,
        })
      ).json()
    ).conversation;
    await rename(path, join(root, "old"));
    await mkdir(path);
    expect(
      (
        await post("/v1/bot-conversations/" + r.id + "/messages", {
          requestId: "message",
          text: "hello",
        })
      ).status,
    ).toBe(409);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
