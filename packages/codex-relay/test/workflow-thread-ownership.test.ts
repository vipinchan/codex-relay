import { expect, it } from "vitest";
import { createBotStore } from "../src/bot-store.js";
import { createApp } from "../src/app.js";
import type { CodexAppServerClient } from "../src/app-server.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

it("blocks generic Relay mutations of Group member Threads without blocking free or independent BOT Sessions", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-owned-thread-"));
  try {
    const botStorePath = join(root, "bot.sqlite");
    const store = await createBotStore(botStorePath);
    const bot = await store.createBot({
      name: "Member",
      color: "#123456",
      instructions: "",
      runtimeMode: "default",
    });
    const group = await store.createConversation({
      kind: "group",
      name: "Group",
      botIds: [bot.id],
      defaultBotId: bot.id,
      workspacePath: root,
    });
    const direct = await store.createConversation({
      kind: "direct",
      botId: bot.id,
      workspacePath: root,
    });
    await store.setThread(group.id, bot.id, "group-thread", 0);
    await store.setThread(direct.id, bot.id, "independent-thread", 0);
    const names = new Map([
      ["group-thread", "Group"],
      ["free-thread", "Free"],
      ["independent-thread", "Independent"],
    ]);
    const mutations: string[] = [];
    const appServer = {
      async readThread(id: string) {
        const now = Date.now() / 1000;
        return {
          id,
          name: names.get(id),
          preview: names.get(id),
          cwd: root,
          createdAt: now,
          updatedAt: now,
          status: { type: "idle" },
          source: "app",
          modelProvider: "fixture",
          turns: [],
        };
      },
      async listThreadTurns() {
        return { data: [], nextCursor: null };
      },
      async setThreadName({ threadId, name }: { threadId: string; name: string }) {
        mutations.push(threadId);
        names.set(threadId, name);
      },
    } as unknown as CodexAppServerClient;
    const app = createApp({ appServer, botStorePath, workspacePath: root });
    const rename = (id: string) =>
      app.request("/v1/threads/" + id + "/name", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "renamed" }),
      });
    const blocked = await rename("group-thread");
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ error: { code: "workflow_owned" } });
    expect((await rename("free-thread")).status).toBe(200);
    expect((await rename("independent-thread")).status).toBe(200);
    expect(mutations).toEqual(["free-thread", "independent-thread"]);
    expect((await app.request("/v1/threads/group-thread?limit=20")).status).toBe(200);
    // Canonical group history stays readable; the generic route cannot archive the member Thread.
    const archive = await app.request("/v1/threads/group-thread", { method: "DELETE" });
    expect(archive.status).toBe(409);
    expect(await archive.json()).toMatchObject({ error: { code: "workflow_owned" } });
    for (const path of ["runs/stream", "rollback", "input/fixture/steer"]) {
      const blocked = await app.request("/v1/threads/group-thread/" + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "fixture only" }),
      });
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toMatchObject({ error: { code: "workflow_owned" } });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
