import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/debug-log.js", () => ({
  relayDebugLog: vi.fn<(event: string, fields?: Record<string, unknown>) => void>(),
}));

import { CodexAppServerClient, type AppServerTurnStartParams } from "../src/app-server.js";
import { relayDebugLog } from "../src/debug-log.js";

type JsonRpcRequest = {
  id?: number;
  method: string;
  params?: Record<string, unknown>;
};

type SharedSocketServer = {
  close: () => Promise<void>;
  connections: WebSocket[];
  requests: JsonRpcRequest[];
};

const socketTempRoot = process.platform === "darwin" ? "/tmp" : tmpdir();

describe("CodexAppServerClient shared socket mode", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it("lists only installed local Codex plugins through the existing app server", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "relay-local-plugins-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const plugin = {
      id: "demo@local",
      name: "demo",
      installed: true,
      enabled: true,
      localVersion: "1.2.0",
      interface: { displayName: "Demo", shortDescription: "Local plugin" },
    };
    const server = await startSharedSocketServer(socketPath, (request) =>
      request.method === "plugin/list"
        ? {
            marketplaces: [
              {
                name: "local",
                plugins: [
                  plugin,
                  { id: "not-installed@local", name: "not-installed", installed: false },
                  plugin,
                ],
              },
            ],
            marketplaceLoadErrors: [],
          }
        : {},
    );
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    const client = new CodexAppServerClient({
      startSharedServer: async () => {
        throw new Error("Expected an existing shared server.");
      },
    });
    try {
      await expect(client.listLocalInstalledPlugins()).resolves.toEqual([
        { id: "demo@local", name: "Demo", description: "Local plugin", version: "1.2.0" },
      ]);
      expect(server.requests.filter((request) => request.method === "plugin/list")).toEqual([
        expect.objectContaining({
          method: "plugin/list",
          params: { marketplaceKinds: ["local"], forceRefetch: false },
        }),
      ]);
      expect(
        server.requests.some(
          (request) => request.method === "turn/start" || request.method === "thread/start",
        ),
      ).toBe(false);
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { recursive: true, force: true });
    }
  });

  it("sends file delivery guidance on new and resumed Relay chat turns", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "relay-file-guidance-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const server = await startSharedSocketServer(socketPath, (request) => {
      if (request.method === "thread/start") return { thread: { id: "new-chat" } };
      if (request.method === "thread/resume") return { thread: { id: request.params?.threadId } };
      if (request.method === "turn/start")
        return { turn: { id: "file-turn", status: "completed", items: [] } };
      return {};
    });
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    vi.stubEnv("CODEX_RELAY_HOME", join(codexHome, "Relay data"));
    const client = new CodexAppServerClient({
      startSharedServer: async () => {
        throw new Error("Expected an existing shared app-server.");
      },
    });
    const chatTurn = {
      cwd: codexHome,
      input: [{ type: "text", text: "Send me the PDF", text_elements: [] }],
      model: "chat-model",
      effort: "high",
      serviceTier: "fast",
      collaborationMode: {
        mode: "default",
        settings: {
          developer_instructions: null,
          model: "chat-model",
          reasoning_effort: "high",
        },
      },
    } satisfies Omit<AppServerTurnStartParams, "threadId">;

    try {
      await client.startThread({ threadSource: "codex-relay" });
      await client.startTurn({
        ...chatTurn,
        threadId: "new-chat",
        clientUserMessageId: "new-user",
      });
      await client.resumeThread({ excludeTurns: true, threadId: "old-chat" });
      await client.startTurn({
        ...chatTurn,
        threadId: "old-chat",
        clientUserMessageId: "old-user",
      });
      const turns = server.requests.filter((request) => request.method === "turn/start");

      expect(turns.map((turn) => turn.params?.threadId)).toEqual(["new-chat", "old-chat"]);
      for (const turn of turns) {
        expect(turn.params).toMatchObject({
          ...chatTurn,
          collaborationMode: {
            mode: "default",
            settings: {
              model: "chat-model",
              reasoning_effort: "high",
              developer_instructions: expect.stringContaining("[Download PDF](./report.pdf)"),
            },
          },
        });
        const mode = turn.params?.collaborationMode as NonNullable<
          AppServerTurnStartParams["collaborationMode"]
        >;
        const guidance = mode.settings.developer_instructions;
        expect(guidance).toContain("Collaboration Mode: Default");
        expect(guidance).toContain(join(codexHome, "Relay data", "deliveries"));
        expect(guidance).toContain("relay-file:");
        expect(guidance).toContain("200 MB");
        expect(guidance).toContain("secure pairing");
      }

      const otherTurns = [
        { ...chatTurn, threadId: "bot-or-title" },
        {
          ...chatTurn,
          threadId: "legacy",
          clientUserMessageId: "legacy-user",
          collaborationMode: null,
        },
        {
          ...chatTurn,
          threadId: "plan",
          clientUserMessageId: "plan-user",
          collaborationMode: { ...chatTurn.collaborationMode, mode: "plan" },
        },
        {
          ...chatTurn,
          threadId: "custom",
          clientUserMessageId: "custom-user",
          collaborationMode: {
            ...chatTurn.collaborationMode,
            settings: { ...chatTurn.collaborationMode.settings, developer_instructions: "Custom" },
          },
        },
      ] satisfies AppServerTurnStartParams[];
      for (const params of otherTurns) {
        await client.startTurn(params);
        expect(server.requests.at(-1)).toMatchObject({ method: "turn/start", params });
      }
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { recursive: true, force: true });
    }
  });

  it("preserves confirmed runtime settings from start and resume response envelopes", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "codex-relay-runtime-envelope-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const server = await startSharedSocketServer(socketPath, (request) => {
      if (request.method === "thread/start" || request.method === "thread/resume") {
        return {
          thread: { id: "runtime-thread" },
          model: request.method === "thread/start" ? "start-model" : "resume-model",
          reasoningEffort: "high",
          serviceTier: "fast",
        };
      }
      return {};
    });
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    const client = new CodexAppServerClient({
      startSharedServer: async () => {
        throw new Error("Expected an existing shared app-server.");
      },
    });
    try {
      await client.initialize();
      expect((await client.startThread({})).runtimeConfig).toEqual({
        model: "start-model",
        reasoningEffort: "high",
        serviceTier: "fast",
      });
      expect((await client.resumeThread({ threadId: "runtime-thread" })).runtimeConfig).toEqual({
        model: "resume-model",
        reasoningEffort: "high",
        serviceTier: "fast",
      });
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { recursive: true, force: true });
    }
  });

  it("reconnects after its shared socket resets without starting another app-server", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "codex-relay-app-server-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const server = await startSharedSocketServer(socketPath);
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    const startSharedServer = vi.fn<() => Promise<never>>(async () => {
      throw new Error("Expected the client to attach to the existing shared app-server.");
    });
    const client = new CodexAppServerClient({ startSharedServer });

    try {
      await client.initialize();
      expect(server.connections).toHaveLength(1);
      await vi.waitFor(() => {
        expect(server.requests.filter((request) => request.method === "initialized")).toHaveLength(
          1,
        );
      });
      expect(startSharedServer).not.toHaveBeenCalled();
      expect(relayDebugLog).toHaveBeenCalledWith("app_server.shared_socket.connected", {
        ownership: "attached",
        socketPath,
      });
      expect(relayDebugLog).toHaveBeenCalledWith("app_server.shared_socket.attached", {
        ownership: "attached",
        socketPath,
      });
      await client.resumeThread({ threadId: "thread-active" });

      server.connections[0]?.terminate();

      await vi.waitFor(
        () => {
          expect(server.connections).toHaveLength(2);
        },
        { timeout: 5_000 },
      );
      await expect(client.listModels()).resolves.toEqual([]);
      expect(server.requests.filter((request) => request.method === "initialize")).toHaveLength(2);
      expect(server.requests.filter((request) => request.method === "thread/resume")).toHaveLength(
        2,
      );
      expect(
        server.requests.filter((request) => request.method === "thread/resume").at(-1)?.params,
      ).toEqual({
        excludeTurns: true,
        initialTurnsPage: { itemsView: "summary", limit: 1, sortDirection: "desc" },
        threadId: "thread-active",
      });
      await vi.waitFor(() => {
        expect(server.requests.filter((request) => request.method === "initialized")).toHaveLength(
          2,
        );
      });
      expect(startSharedServer).not.toHaveBeenCalled();
      expect(client.appServerMode).toBe("socket");
      expect(relayDebugLog).toHaveBeenCalledWith(
        "app_server.shared_socket.disconnected",
        expect.objectContaining({ ownership: "attached" }),
      );
      expect(relayDebugLog).toHaveBeenCalledWith("app_server.shared_socket.reconnected", {
        ownership: "attached",
        socketPath,
      });
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { force: true, recursive: true });
    }
  });

  it("replays a turn that completed while the shared socket was disconnected", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "codex-relay-app-server-gap-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const now = Date.now() / 1_000;
    let resumedTurn: {
      id: string;
      items: Array<Record<string, unknown>>;
      itemsView: string;
      status: string;
      error: null;
      startedAt: number;
      completedAt: number | null;
      durationMs: number | null;
    } = {
      id: "turn-gap",
      items: [],
      itemsView: "notLoaded",
      status: "inProgress",
      error: null,
      startedAt: now,
      completedAt: null,
      durationMs: null,
    };
    const server = await startSharedSocketServer(socketPath, (request) => {
      if (request.method !== "thread/resume") {
        return request.method === "model/list" ? { data: [] } : {};
      }
      return {
        initialTurnsPage: { data: [resumedTurn] },
        thread: {
          id: "thread-gap",
          status: { type: resumedTurn.status === "inProgress" ? "active" : "idle" },
          turns: [],
        },
      };
    });
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    const client = new CodexAppServerClient({
      startSharedServer: async () => {
        throw new Error("Expected the client to attach to the existing shared app-server.");
      },
    });
    const notifications: Array<{ method: string; params: unknown }> = [];
    client.onNotification((notification) => notifications.push(notification));

    try {
      await client.initialize();
      await client.resumeThread({ excludeTurns: true, threadId: "thread-gap" });
      resumedTurn = {
        ...resumedTurn,
        items: [
          {
            id: "assistant-gap",
            text: "Recovered after reconnect",
            type: "agentMessage",
          },
        ],
        itemsView: "summary",
        status: "completed",
        completedAt: now + 1,
        durationMs: 1_000,
      };

      server.connections[0]?.terminate();

      await vi.waitFor(
        () => {
          expect(notifications).toContainEqual({
            method: "turn/completed",
            params: {
              threadId: "thread-gap",
              turn: resumedTurn,
            },
          });
        },
        { timeout: 5_000 },
      );
      expect(
        server.requests.filter((request) => request.method === "thread/resume").at(-1)?.params,
      ).toEqual({
        excludeTurns: true,
        initialTurnsPage: { itemsView: "summary", limit: 1, sortDirection: "desc" },
        threadId: "thread-gap",
      });
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { force: true, recursive: true });
    }
  });

  it("bounds the recent thread list and never follows older history cursors", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "codex-relay-app-server-pages-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const server = await startSharedSocketServer(socketPath, (request) => {
      if (request.method !== "thread/list") {
        return {};
      }
      return request.params?.cursor === "page-2"
        ? { data: [{ id: "thread-older" }], nextCursor: null }
        : { data: [{ id: "thread-newer" }], nextCursor: "page-2" };
    });
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    const client = new CodexAppServerClient({
      startSharedServer: async () => {
        throw new Error("Expected the client to attach to the existing shared app-server.");
      },
    });

    try {
      const threads = await client.listThreads(1);
      const requests = server.requests.filter((request) => request.method === "thread/list");

      expect(threads.map((thread) => thread.id)).toEqual(["thread-newer"]);
      expect(requests).toHaveLength(1);
      expect(requests[0]?.params).toMatchObject({
        limit: 1,
        modelProviders: [],
        sortKey: "recency_at",
        sortDirection: "desc",
        sourceKinds: ["cli", "vscode", "exec", "appServer"],
      });
      expect(requests[0]?.params).toHaveProperty("useStateDbOnly", true);
      expect(requests[0]?.params).not.toHaveProperty("cursor");
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { force: true, recursive: true });
    }
  });

  it("hydrates missing native session origin without loading conversation turns", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "codex-relay-thread-origin-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const server = await startSharedSocketServer(socketPath, (request) => {
      if (request.method === "thread/list")
        return {
          data: [
            { id: "managed", threadSource: null },
            { id: "native-user", threadSource: "user" },
          ],
          nextCursor: "page-2",
        };
      if (request.method === "thread/read")
        return {
          thread: { id: "managed", threadSource: "codex-relay-bot" },
        };
      return {};
    });
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    const client = new CodexAppServerClient();
    try {
      const page = await client.listThreadsPage({ limit: 20, includeThreadSource: true });
      expect(page).toEqual({
        data: [
          { id: "managed", threadSource: "codex-relay-bot" },
          { id: "native-user", threadSource: "user" },
        ],
        nextCursor: "page-2",
      });
      expect(
        server.requests.filter((request) => request.method === "thread/read").map((r) => r.params),
      ).toEqual([{ threadId: "managed", includeTurns: false }]);
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { force: true, recursive: true });
    }
  });

  it("returns thread page cursors and forwards continuation without rescanning an empty page", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "codex-relay-thread-pages-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const server = await startSharedSocketServer(socketPath, (request) => {
      if (request.method !== "thread/list") return {};
      return request.params?.cursor
        ? { data: [], nextCursor: null }
        : { data: [{ id: "recent-thread" }], nextCursor: "older-page" };
    });
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    const client = new CodexAppServerClient();
    try {
      await expect(client.listThreadsPage({ limit: 20 })).resolves.toEqual({
        data: [{ id: "recent-thread" }],
        nextCursor: "older-page",
      });
      await expect(client.listThreadsPage({ limit: 20, cursor: "older-page" })).resolves.toEqual({
        data: [],
        nextCursor: null,
      });
      const requests = server.requests.filter((request) => request.method === "thread/list");
      expect(requests).toHaveLength(2);
      expect(requests[1]?.params).toMatchObject({
        cursor: "older-page",
        limit: 20,
        useStateDbOnly: true,
      });
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { force: true, recursive: true });
    }
  });

  it("loads full turn pages from newest to oldest using the returned cursor", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "codex-relay-turn-pages-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const newerTurn = {
      id: "turn-newer",
      items: [{ id: "message-newer", type: "agentMessage", text: "Recent reply" }],
      status: "completed",
      startedAt: 2,
      completedAt: 3,
    };
    const olderTurn = {
      id: "turn-older",
      items: [{ id: "message-older", type: "userMessage", content: [] }],
      status: "completed",
      startedAt: 0,
      completedAt: 1,
    };
    const server = await startSharedSocketServer(socketPath, (request) => {
      if (request.method !== "thread/turns/list") return {};
      return request.params?.cursor === "older-cursor"
        ? { data: [olderTurn], nextCursor: null, backwardsCursor: "backwards-older" }
        : { data: [newerTurn], nextCursor: "older-cursor", backwardsCursor: "backwards-newer" };
    });
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    const client = new CodexAppServerClient();

    try {
      await expect(client.listThreadTurns("long-thread")).resolves.toEqual({
        data: [newerTurn],
        nextCursor: "older-cursor",
      });
      await expect(
        client.listThreadTurns("long-thread", { cursor: "older-cursor", limit: 10 }),
      ).resolves.toEqual({ data: [olderTurn], nextCursor: null });
      await client.listThreadTurns("long-thread", { limit: 1, sortDirection: "asc" });
      expect(server.requests.filter((request) => request.method === "thread/turns/list")).toEqual([
        expect.objectContaining({
          params: {
            threadId: "long-thread",
            limit: 20,
            sortDirection: "desc",
            itemsView: "full",
          },
        }),
        expect.objectContaining({
          params: {
            threadId: "long-thread",
            cursor: "older-cursor",
            limit: 10,
            sortDirection: "desc",
            itemsView: "full",
          },
        }),
        expect.objectContaining({
          params: {
            threadId: "long-thread",
            limit: 1,
            sortDirection: "asc",
            itemsView: "full",
          },
        }),
      ]);
      expect(server.requests.some((request) => request.method === "thread/read")).toBe(false);
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { force: true, recursive: true });
    }
  });

  it("continues legacy discovery pages using the same history source", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "codex-relay-legacy-list-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const server = await startSharedSocketServer(socketPath, (request) => {
      if (request.method !== "thread/list") return {};
      if (request.params?.useStateDbOnly) return { data: [], nextCursor: null };
      return request.params?.cursor
        ? { data: [{ id: "oldest-legacy" }], nextCursor: null }
        : { data: [{ id: "recent-legacy" }], nextCursor: "legacy-next" };
    });
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    const client = new CodexAppServerClient();
    try {
      const recent = await client.listThreadsPage({ limit: 20 });
      const older = await client.listThreadsPage({ limit: 20, cursor: recent.nextCursor! });
      expect(older.data.map((thread) => thread.id)).toEqual(["oldest-legacy"]);
      const last = server.requests.filter((request) => request.method === "thread/list").at(-1);
      expect(last?.params).toMatchObject({ cursor: "legacy-next", limit: 20 });
      expect(last?.params).not.toHaveProperty("useStateDbOnly");
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { force: true, recursive: true });
    }
  });

  it("discovers history for an empty index and defaults to twenty recent threads", async () => {
    const codexHome = await mkdtemp(join(socketTempRoot, "codex-relay-empty-index-"));
    const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
    const server = await startSharedSocketServer(socketPath, (request) => {
      if (request.method !== "thread/list") return {};
      return request.params?.useStateDbOnly
        ? { data: [], nextCursor: null }
        : { data: [{ id: "legacy-thread" }], nextCursor: "older" };
    });
    vi.stubEnv("CODEX_HOME", codexHome);
    vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
    vi.stubEnv("CODEX_RELAY_THREAD_LIST_LIMIT", "20");
    const client = new CodexAppServerClient();
    try {
      await expect(client.listThreads()).resolves.toEqual([{ id: "legacy-thread" }]);
      const requests = server.requests.filter((request) => request.method === "thread/list");
      expect(requests).toHaveLength(2);
      expect(requests[0]?.params).toMatchObject({
        limit: 20,
        modelProviders: [],
        useStateDbOnly: true,
      });
      expect(requests[1]?.params).toMatchObject({ limit: 20, modelProviders: [] });
      expect(requests[1]?.params).not.toHaveProperty("useStateDbOnly");
      expect(requests[1]?.params).not.toHaveProperty("cursor");
      vi.stubEnv("CODEX_RELAY_THREAD_LIST_LIMIT", "10");
      await client.listThreads();
      expect(
        server.requests.filter((request) => request.method === "thread/list").at(-1)?.params,
      ).toHaveProperty("limit", 10);
    } finally {
      client.close();
      await server.close();
      await rm(codexHome, { force: true, recursive: true });
    }
  });

  it.each(["0", "-1", "1.5", "NaN"])(
    "rejects invalid thread limits before connecting: %s",
    async (limit) => {
      vi.stubEnv("CODEX_RELAY_THREAD_LIST_LIMIT", limit);
      const client = new CodexAppServerClient();
      await expect(client.listThreads()).rejects.toThrow("positive integer");
      client.close();
    },
  );

  it.skipIf(process.platform === "win32")(
    "replaces a stale Unix socket after a slow shared app-server startup",
    async () => {
      // Given: a stale socket path and a real child that needs four seconds before listening.
      const codexHome = await mkdtemp(join(socketTempRoot, "codex-relay-slow-app-server-"));
      const fakeCodexBinary = join(codexHome, "fake-codex");
      const socketPath = join(codexHome, "app-server-control", "app-server-control.sock");
      await mkdir(dirname(socketPath), { recursive: true });
      await writeFile(socketPath, "");
      await writeFile(
        fakeCodexBinary,
        `#!/usr/bin/env node
import { mkdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { WebSocketServer } from ${JSON.stringify(import.meta.resolve("ws"))};

await setTimeout(4_000);
const socketPath = join(process.env.CODEX_HOME, "app-server-control", "app-server-control.sock");
await mkdir(join(process.env.CODEX_HOME, "app-server-control"), { recursive: true });
await rm(socketPath, { force: true });
const server = createServer();
const webSocketServer = new WebSocketServer({ server });
webSocketServer.on("connection", (socket) => {
  socket.on("message", (data) => {
    const request = JSON.parse(String(data));
    socket.send(JSON.stringify({
      id: request.id,
      result: request.method === "model/list" ? { data: [] } : {},
    }));
  });
});
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(socketPath, () => {
    server.off("error", reject);
    resolve();
  });
});
process.stdin.resume();
`,
      );
      await chmod(fakeCodexBinary, 0o755);
      vi.stubEnv("CODEX_BIN", fakeCodexBinary);
      vi.stubEnv("CODEX_HOME", codexHome);
      vi.stubEnv("CODEX_RELAY_APP_SERVER_MODE", "socket");
      const client = new CodexAppServerClient();

      try {
        // When: the relay initializes its shared app-server client.
        await client.initialize();

        // Then: it waits for a real listener instead of treating the stale path as ready.
        await expect(client.listModels()).resolves.toEqual([]);
      } finally {
        client.close();
        await rm(codexHome, { force: true, recursive: true });
      }
    },
    12_000,
  );
});

async function startSharedSocketServer(
  socketPath: string,
  responseForRequest: (request: JsonRpcRequest) => unknown = (request) =>
    request.method === "model/list"
      ? { data: [] }
      : request.method === "thread/resume"
        ? { thread: { id: request.params?.threadId } }
        : {},
): Promise<SharedSocketServer> {
  await mkdir(dirname(socketPath), { recursive: true });
  const connections: WebSocket[] = [];
  const requests: JsonRpcRequest[] = [];
  const server = createServer();
  const webSocketServer = new WebSocketServer({ server });
  webSocketServer.on("connection", (socket) => {
    connections.push(socket);
    socket.on("message", (data) => {
      const request = JSON.parse(String(data)) as JsonRpcRequest;
      requests.push(request);
      if (typeof request.id !== "number") {
        return;
      }
      socket.send(
        JSON.stringify({
          id: request.id,
          result: responseForRequest(request),
        }),
      );
    });
  });
  await listen(server, socketPath);

  return {
    connections,
    requests,
    async close() {
      for (const socket of connections) {
        socket.terminate();
      }
      await new Promise<void>((resolve, reject) => {
        webSocketServer.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          server.close((serverError) => {
            if (serverError) {
              reject(serverError);
              return;
            }
            resolve();
          });
        });
      });
    },
  };
}

function listen(server: Server, socketPath: string) {
  return new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, () => {
      server.off("error", reject);
      resolve();
    });
  });
}
