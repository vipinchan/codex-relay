import { expect, it } from "vitest";
import { mkdtemp, realpath, rm, stat, rename, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.js";
import type { CodexAppServerClient } from "../src/app-server.js";

it("allocates actual named member cwd per template Group and reuses exact Thread and cwd", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "relay-group-workspace-")));
  const paths = new Map<string, string>();
  let wrongStart = false,
    wrongResume = false;
  const turns: { threadId: string; cwd: string; sandboxPolicy?: unknown }[] = [];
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
    async startThread(input: { cwd: string }) {
      const id = "thread-" + (paths.size + 1);
      paths.set(id, input.cwd);
      return { id, cwd: wrongStart ? root : input.cwd };
    },
    async resumeThread(input: { threadId: string; cwd: string }) {
      expect(input.cwd).toBe(paths.get(input.threadId));
      return { id: input.threadId, cwd: wrongResume ? root : input.cwd };
    },
    async readThread(threadId: string) {
      return { id: threadId, cwd: paths.get(threadId), turns: [] };
    },
    async startTurn(input: { threadId: string; cwd: string }) {
      turns.push(input);
      return {
        id: "turn-" + turns.length,
        status: { type: "completed" },
        items: [{ type: "agentMessage", id: "answer", text: "fixture" }],
      };
    },
  } as unknown as CodexAppServerClient;
  try {
    const app = createApp({ appServer, workspacePath: root, botStorePath: ":memory:" });
    const post = async (path: string, body: unknown) =>
      await app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const bots = [];
    for (let i = 0; i < 2; i++)
      bots.push(
        (
          await (
            await post("/v1/bots", { name: "Same BOT", color: "#123456", instructions: "fixture" })
          ).json()
        ).bot,
      );
    const template = (
      await (
        await post("/v1/workflow/group-templates", {
          requestId: "template",
          name: "T",
          botIds: bots.map((b) => b.id),
          defaultBotId: bots[0].id,
        })
      ).json()
    ).template;
    expect(
      (
        await post("/v1/workflow/group-templates/" + template.id + "/publish", {
          expectedRevision: 1,
        })
      ).status,
    ).toBe(200);
    const create = async (requestId: string) =>
      (
        await (
          await post("/v1/workflow/group-instances", {
            requestId,
            templateId: template.id,
            templateVersion: 1,
            name: "Group",
            workspacePath: root,
          })
        ).json()
      ).conversation;
    const a = await create("A"),
      b = await create("B");
    expect(paths.size).toBe(0);
    const send = async (groupId: string, requestId: string, mentionBotIds?: string[]) => {
      const path = "/v1/bot-conversations/" + groupId + "/messages";
      expect((await post(path, { requestId, text: "fixture", mentionBotIds })).status).toBe(201);
      for (let i = 0; i < 100; i++) {
        const messages = (await (await app.request(path)).json()).messages;
        if (
          messages.some((m: { sender: string }) => m.sender === "bot") &&
          !messages.some((m: { status: string }) => m.status === "running")
        )
          return messages;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error("fixture timed out");
    };
    await send(
      a.id,
      "first",
      bots.map((x) => x.id),
    );
    expect(paths.size).toBe(2);
    const first = paths.get("thread-1")!,
      second = paths.get("thread-2")!;
    for (const [dir, bot] of [
      [first, bots[0]],
      [second, bots[1]],
    ] as const) {
      expect(dir).toContain(
        join(root, ".relay", "workflows", a.id, "bots", "Same_BOT--" + bot.id, "sessions"),
      );
      expect((await stat(dir)).isDirectory()).toBe(true);
      expect(await realpath(dir)).toBe(dir);
    }
    expect(first).not.toBe(second);
    const definition = await (await app.request("/v1/bots/" + bots[0].id + "/definition")).json();
    const renamed = await app.request("/v1/bots/" + bots[0].id, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Renamed BOT", expectedRevision: definition.revision }),
    });
    expect(renamed.status).toBe(200);
    await send(a.id, "again");
    expect(paths.size).toBe(2);
    expect(turns.at(-1)).toMatchObject({
      threadId: "thread-1",
      cwd: first,
      sandboxPolicy: { type: "workspaceWrite", writableRoots: [root] },
    });
    await send(b.id, "other");
    expect(paths.size).toBe(3);
    expect(paths.get("thread-3")).toContain(join(root, ".relay", "workflows", b.id, "bots"));
    const bindings = (await (await app.request("/v1/session-bindings")).json()).sessions;
    expect(bindings.find((x: { threadId: string }) => x.threadId === "thread-1")).toMatchObject({
      workspacePath: first,
      projectPath: root,
      ownerId: a.id,
    });
    const third = paths.get("thread-3")!;
    await rename(third, third + "-moved");
    await symlink(third + "-moved", third);
    const count = turns.length;
    const messages = await send(b.id, "blocked-symlink");
    expect(turns).toHaveLength(count);
    expect(
      messages.some(
        (m: { status: string; content: string }) =>
          m.status === "failed" && m.content.toLowerCase().includes("workspace"),
      ),
    ).toBe(true);
    wrongResume = true;
    const wrongResumeMessages = await send(a.id, "wrong-native-resume");
    expect(turns).toHaveLength(count);
    expect(
      wrongResumeMessages.some(
        (m: { status: string; content: string }) =>
          m.status === "failed" && m.content.includes("cwd"),
      ),
    ).toBe(true);
    wrongResume = false;
    const c = await create("C");
    wrongStart = true;
    const wrongStartMessages = await send(c.id, "wrong-native-start");
    expect(turns).toHaveLength(count);
    expect(
      wrongStartMessages.some(
        (m: { status: string; content: string }) =>
          m.status === "failed" && m.content.includes("cwd"),
      ),
    ).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
