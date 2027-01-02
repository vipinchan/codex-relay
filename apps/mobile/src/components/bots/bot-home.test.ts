import { describe, expect, it, vi } from "vitest";

import { botHomeSummary, resolveDirectBotConversation } from "./bot-home";

type TestConversation = { id: string; kind: "direct" | "group"; botId: string };
type ListConversations = () => Promise<TestConversation[]>;

describe("botHomeSummary", () => {
  it("uses the first readable sentence rather than role instructions or Markdown headings", () => {
    expect(
      botHomeSummary(
        "# 角色\n你是一位资深编辑，拥有十年经验。\n\n**润色文案**、修正表达。支持多种风格。",
      ),
    ).toBe("润色文案、修正表达。");
    expect(botHomeSummary("## Instructions\nYou are an editor.\n\nPolish drafts. Fix typos.")).toBe(
      "Polish drafts.",
    );
  });

  it("omits raw instructions when no readable summary exists", () => {
    expect(botHomeSummary("# 角色\n你是一个专业助手。\n\n```md\n隐藏细节。\n```")).toBeUndefined();
    expect(botHomeSummary("   ")).toBeUndefined();
  });
});

describe("resolveDirectBotConversation", () => {
  it("opens the existing direct conversation for the selected bot", async () => {
    const existing = { id: "chat", kind: "direct", botId: "bot" } as const;
    const list = vi
      .fn<ListConversations>()
      .mockResolvedValue([
        { id: "group", kind: "group", botId: "bot" },
        { id: "other", kind: "direct", botId: "other-bot" },
        existing,
      ]);
    await expect(resolveDirectBotConversation("bot", list)).resolves.toBe(existing);
  });

  it("never opens a Workflow-owned stage as an ordinary BOT chat", async () => {
    const workflow = {
      id: "workflow",
      kind: "direct" as const,
      botId: "bot",
      workflow: { runId: "run" },
    };
    const normal = { id: "normal", kind: "direct" as const, botId: "bot" };
    await expect(
      resolveDirectBotConversation("bot", async () => [workflow, normal]),
    ).resolves.toEqual(normal);
    await expect(
      resolveDirectBotConversation("bot", async () => [workflow]),
    ).resolves.toBeUndefined();
  });
  it("returns no conversation when no match exists so the caller can request a workspace", async () => {
    const offline = new Error("Offline");
    const list = vi.fn<ListConversations>();
    list.mockRejectedValueOnce(offline);
    list.mockResolvedValueOnce([]);
    await expect(resolveDirectBotConversation("bot", list)).rejects.toBe(offline);
    await expect(resolveDirectBotConversation("bot", list)).resolves.toBeUndefined();
  });
});

it("resolves the newest independent BOT session even when API history is unordered", async () => {
  const older = {
    id: "older",
    kind: "direct" as const,
    botId: "bot",
    updatedAt: "2026-12-01T00:00:00Z",
  };
  const newest = { ...older, id: "latest", updatedAt: "2026-12-02T00:00:00Z" };
  const managed = {
    ...newest,
    id: "workflow",
    updatedAt: "2026-12-03T00:00:00Z",
    workflow: { runId: "run" },
  };
  await expect(
    resolveDirectBotConversation("bot", async () => [older, managed, newest]),
  ).resolves.toEqual(newest);
});
