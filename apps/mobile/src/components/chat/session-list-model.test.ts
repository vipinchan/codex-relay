import { expect, it } from "vitest";
import {
  filterSessionList,
  mergeSessionList,
  sessionAssociationOptions,
  sessionBindingLabel,
  sessionGateLabel,
  sessionProjectPath,
} from "./session-list-model";
import type { BotSessionBinding, ThreadSummary } from "codex-relay/api-schema";
const time = "2026-12-28T00:00:00Z";
const base = {
  createdAt: time,
  updatedAt: time,
  state: "idle" as const,
  workspacePath: "/tmp",
  preview: null,
  ownerId: null,
  ownerName: null,
  stageName: null,
};
it("deduplicates real native Threads and filters by origin, Group, BOT or stage", () => {
  const native: ThreadSummary = {
    id: "t1",
    title: "free alias",
    createdAt: time,
    updatedAt: time,
    state: "idle",
    messageCount: 1,
  };
  const free = { ...native, id: "free", title: "free" };
  const bot: BotSessionBinding = {
    ...base,
    conversationId: "c1",
    botId: "b1",
    botName: "Writer",
    threadId: "t1",
    kind: "direct",
    origin: "bot",
  };
  const group: BotSessionBinding = {
    ...base,
    conversationId: "g",
    botId: "b1",
    botName: "Writer",
    threadId: "g1",
    kind: "group",
    origin: "workflow",
    ownerName: "Team",
    ownerId: "g",
  };
  const rows = mergeSessionList(
    [native, free],
    [bot, group, { ...group, botName: "Reviewer", botId: "b2", threadId: "g2" }],
  );
  expect(rows).toHaveLength(4);
  expect(filterSessionList(rows, "free", "").map((r) => r.id)).toEqual(["free"]);
  expect(filterSessionList(rows, "workflow", "team").map((r) => r.id)).toEqual(["g1", "g2"]);
  expect(filterSessionList(rows, "bot", "writer").map((r) => r.id)).toEqual(["t1"]);
});

it("requires a real Thread id, preserves native titles, and combines exact BOT/Workflow identities independently of display names", () => {
  const free: ThreadSummary = {
    id: "free",
    title: "Original",
    createdAt: time,
    updatedAt: time,
    state: "idle",
    messageCount: 0,
  };
  const b: BotSessionBinding = {
    ...base,
    conversationId: "c1",
    botId: "botA",
    botName: "A",
    threadId: "native1",
    kind: "direct",
    origin: "workflow",
    ownerId: "run1",
    ownerName: "Same name",
  };
  const second = {
    ...b,
    conversationId: "c2",
    botId: "botB",
    threadId: "native2",
    ownerId: "run2",
  };
  const draft = { ...b, conversationId: "pending", threadId: null };
  const rows = mergeSessionList([{ ...free, id: "native1" }, free], [b, second, draft]);
  expect(rows.map((r) => r.id)).not.toContain("bot-draft:pending");
  expect(rows.find((r) => r.id === "native1")?.title).toBe("Original");
  expect(
    filterSessionList(rows, "all", "", { botId: "botA", workflowId: "run1" }).map((r) => r.id),
  ).toEqual(["native1"]);
  expect(
    filterSessionList(rows, "workflow", "Same name", { workflowId: "run2" }).map((r) => r.id),
  ).toEqual(["native2"]);
  expect(filterSessionList(rows, "free", "", { botId: "botA" })).toEqual([]);
  expect(sessionAssociationOptions(rows, "workflow")).toEqual([
    { id: "run1", label: "Same name · run1" },
    { id: "run2", label: "Same name · run2" },
  ]);
});

it("distinguishes Group/Pipeline provenance from BOT and never infers a gate from idle state", () => {
  const b = {
    ...base,
    conversationId: "c",
    botId: "b",
    botName: "Writer",
    threadId: "t",
    kind: "direct",
    origin: "workflow",
    ownerName: "Team",
    stageName: "Review",
  } as const;
  expect(sessionBindingLabel(b)).toBe("Pipeline · Team · Review · Writer");
  expect(sessionBindingLabel({ ...b, kind: "group", stageName: null })).toBe(
    "Group · Team · Writer",
  );
  expect(sessionBindingLabel({ ...b, origin: "bot" })).toBe("BOT · Writer");
  expect(sessionGateLabel(b, false)).toBeUndefined();
  expect(sessionGateLabel({ ...b, gateDecision: "approved" }, false)).toEqual({
    text: "Accepted",
    tone: "success",
  });
  expect(sessionGateLabel({ ...b, gateDecision: "rejected" }, true)).toEqual({
    text: "已驳回",
    tone: "danger",
  });
});

it("groups private Workflow session folders by the actual Run project without replacing the execution cwd", () => {
  const b = {
    ...base,
    conversationId: "c",
    botId: "b",
    botName: "Writer",
    threadId: "t",
    kind: "direct",
    origin: "workflow",
    ownerName: "Run",
    workspacePath: "/work/project/.relay/sessions/uuid",
    projectPath: "/work/project",
  } as const;
  const [r] = mergeSessionList([], [b]);
  expect(r.cwd).toBe("/work/project/.relay/sessions/uuid");
  expect(sessionProjectPath(r)).toBe("/work/project");
  expect(filterSessionList([r], "workflow", "/work/project")).toEqual([r]);
  const [unresolved] = mergeSessionList([], [{ ...b, projectPath: undefined }]);
  expect(sessionProjectPath(unresolved)).toBeUndefined();
});
