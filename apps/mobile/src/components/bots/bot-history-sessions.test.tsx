import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actions: {} as Record<string, () => void>,
  push: vi.fn<(route: unknown) => void>(),
  conversations: [
    {
      id: "first",
      kind: "direct",
      botId: "bot",
      name: "First task",
      workspacePath: "/work/first",
      updatedAt: "2026-12-01T00:00:00Z",
    },
    {
      id: "second",
      kind: "direct",
      botId: "bot",
      name: "Second task",
      workspacePath: "/work/second",
      updatedAt: "2026-12-02T00:00:00Z",
    },
    {
      id: "managed",
      kind: "direct",
      botId: "bot",
      name: "Workflow only",
      workflow: { runId: "run" },
      workspacePath: "/work/managed",
      updatedAt: "2026-12-03T00:00:00Z",
    },
    { id: "group", kind: "group", botId: "bot", name: "Group only" },
    { id: "other", kind: "direct", botId: "other-bot", name: "Other BOT" },
  ],
}));
vi.mock("react-native", () => ({
  ActivityIndicator: () => null,
  Platform: { select: (values: { default: unknown }) => values.default },
  Pressable: ({ children }: { children: React.ReactNode }) => children,
  ScrollView: ({ children }: { children: React.ReactNode }) => children,
  TextInput: () => null,
  View: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("react-native-unistyles", async () => {
  const { appearanceDark } = await import("@/constants/appearance");
  return {
    StyleSheet: { create: (styles: (theme: unknown) => unknown) => styles(appearanceDark) },
  };
});
vi.mock("@/hooks/use-theme", async () => {
  const { appearanceDark } = await import("@/constants/appearance");
  return { useTheme: () => appearanceDark };
});
vi.mock("@/components/ui/text", () => ({
  Text: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/ui/icon", () => ({ Icon: () => null }));
vi.mock("@/hooks/use-computer-operations", () => ({ useComputerOperations: () => ({}) }));
vi.mock("@/lib/codex-relay-api", () => ({
  getCodexRelayCacheIdentity: () => "server",
  listBots: () => undefined,
  listBotsIncludingArchived: () => undefined,
  listBotConversations: () => undefined,
  listBotSessionBindings: () => undefined,
  searchBotHistory: () => undefined,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data:
      queryKey[0] === "bots"
        ? [{ id: "bot", name: "Editor" }]
        : queryKey[0] === "session-bindings"
          ? []
          : state.conversations,
  }),
  useInfiniteQuery: () => ({}),
}));
vi.mock("expo-router", () => ({ router: { push: state.push } }));
vi.mock("./bot-ui", () => ({
  BotPage: ({ children }: { children: React.ReactNode }) => children,
  BotPrimaryButton: () => null,
  BotRow: ({
    title,
    subtitle,
    onPress,
  }: {
    title: string;
    subtitle?: string;
    onPress: () => void;
  }) => {
    state.actions[title] = onPress;
    return (
      <>
        {title}
        {subtitle}
      </>
    );
  },
  botError: (error: unknown) => String(error),
  botText: (_zh: string, en: string) => en,
}));

import { BotHistoryScreen } from "./BotHistoryScreen";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  state.actions = {};
});

it("lists the selected BOT's existing direct sessions with workspace context and opens the exact session", () => {
  const html = renderToStaticMarkup(<BotHistoryScreen botId="bot" />);
  expect(html).toContain("First task");
  expect(html).toContain("/work/second");
  expect(html).not.toContain("Group only");
  expect(html).not.toContain("Workflow only");
  expect(html).not.toContain("/work/managed");
  expect(html).not.toContain("Other BOT");
  expect(Object.keys(state.actions)).toContain("second · Second task");
  state.actions["second · Second task"]();
  expect(state.push).toHaveBeenCalledWith({
    pathname: "/bot-chat/[conversationId]",
    params: { conversationId: "second" },
  });
});
