import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  create: vi.fn<(input: unknown) => Promise<{ id: string; kind: string; botId: string }>>(),
  invalidate: vi.fn<() => Promise<void>>(),
  set: vi.fn<() => void>(),
  replace: vi.fn<() => void>(),
  onCreate: undefined as undefined | ((path: string) => Promise<void>),
}));
vi.mock("@/components/chat/NewChatWorkspaceScreen", () => ({
  NewChatWorkspaceScreen: ({ onCreate }: { onCreate: (path: string) => Promise<void> }) => {
    state.onCreate = onCreate;
    return null;
  },
}));
vi.mock("@/hooks/use-computer-operations", () => ({
  useComputerOperations: () => ({ createBotConversation: state.create }),
}));
vi.mock("@/lib/codex-relay-api", () => ({
  createBotConversation: () => undefined,
  getCodexRelayCacheIdentity: () => "server",
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: state.invalidate, setQueryData: state.set }),
}));
vi.mock("expo-router", () => ({ router: { replace: state.replace } }));

import { BotNewChatScreen } from "./BotNewChatScreen";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  state.onCreate = undefined;
  state.invalidate.mockResolvedValue(undefined);
});

it("creates a fresh direct conversation in the selected directory and opens it", async () => {
  state.create.mockResolvedValue({ id: "new-id", kind: "direct", botId: "bot-id" });
  renderToStaticMarkup(<BotNewChatScreen botId="bot-id" />);
  await state.onCreate!("/work/project");
  expect(state.create).toHaveBeenCalledWith({
    kind: "direct",
    botId: "bot-id",
    workspacePath: "/work/project",
  });
  expect(state.set).toHaveBeenCalledWith(
    ["bot-conversation", "server", "new-id"],
    expect.objectContaining({ id: "new-id" }),
  );
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ["bot-conversations", "server"] });
  expect(state.replace).toHaveBeenCalledWith({
    pathname: "/bot-chat/[conversationId]",
    params: { conversationId: "new-id" },
  });
});

it("does not navigate or update the cache when creation fails", async () => {
  state.create.mockRejectedValue(new Error("invalid directory"));
  renderToStaticMarkup(<BotNewChatScreen botId="bot-id" />);
  await expect(state.onCreate!("/invalid")).rejects.toThrow("invalid directory");
  expect(state.set).not.toHaveBeenCalled();
  expect(state.replace).not.toHaveBeenCalled();
});
