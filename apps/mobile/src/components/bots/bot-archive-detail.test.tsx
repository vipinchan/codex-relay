import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  archived: false,
  actions: {} as Record<string, () => void>,
  archive: vi.fn(),
  restore: vi.fn(),
  invalidate: vi.fn(),
  alert: vi.fn(),
}));
vi.mock("react-native", () => ({
  ActivityIndicator: () => null,
  Alert: { alert: state.alert },
  Platform: { select: (values: { default: unknown }) => values.default },
  Pressable: ({ children }: { children: React.ReactNode }) => children,
  ScrollView: ({ children }: { children: React.ReactNode }) => children,
  View: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("react-native-unistyles", async () => {
  const { appearanceDark } = await import("@/constants/appearance");
  return {
    StyleSheet: {
      create: (styles: (theme: unknown) => unknown) => styles(appearanceDark),
      hairlineWidth: 1,
    },
  };
});
vi.mock("@/hooks/use-theme", async () => {
  const { appearanceDark } = await import("@/constants/appearance");
  return { useTheme: () => appearanceDark };
});
vi.mock("@/components/chat/workspace-preview/WorkspaceMarkdownPreview", () => ({
  WorkspaceMarkdownPreview: () => null,
}));
vi.mock("@/components/ui/text", () => ({
  Text: ({ children, onPress }: { children: React.ReactNode; onPress?: () => void }) => {
    if (onPress && typeof children === "string") state.actions[children] = onPress;
    return children;
  },
}));
vi.mock("@/hooks/use-computer-operations", () => ({
  useComputerOperations: () => ({ archiveBot: state.archive, restoreBot: state.restore }),
}));
vi.mock("@/lib/codex-relay-api", () => ({
  getCodexRelayCacheIdentity: () => "server",
  listBots: () => undefined,
  listBotsIncludingArchived: () => undefined,
  listBotConversations: () => undefined,
  deleteBot: () => undefined,
  archiveBot: () => undefined,
  restoreBot: () => undefined,
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: state.invalidate }),
  useQuery: () => ({
    data: [
      {
        id: "bot",
        name: "Editor",
        color: "#123456",
        instructions: "",
        runtimeMode: "default",
        archivedAt: state.archived ? "2026-12-28T00:00:00Z" : null,
      },
    ],
  }),
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn(), back: vi.fn() } }));
vi.mock("./bot-ui", () => ({
  BotAvatar: () => null,
  BotPrimaryButton: ({ label }: { label: string }) => label,
  BotPage: ({ children }: { children: React.ReactNode }) => children,
  BotRow: ({ title, onPress }: { title: string; onPress: () => void }) => {
    state.actions[title] = onPress;
    return title;
  },
  botText: (_zh: string, en: string) => en,
  botError: String,
}));
import { BotDetailScreen } from "./BotDetailScreen";
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  state.actions = {};
  state.archived = false;
});
it("offers reversible archive for active roles rather than destructive removal", () => {
  const html = renderToStaticMarkup(<BotDetailScreen botId="bot" />);
  expect(html).toContain("Archive BOT");
  expect(html).toContain("New independent chat");
});
it("keeps historical navigation but hides new session and edit for an archived role", () => {
  state.archived = true;
  const html = renderToStaticMarkup(<BotDetailScreen botId="bot" />);
  expect(html).toContain("Restore BOT");
  expect(html).toContain("History");
  expect(html).not.toContain("New independent chat");
  expect(html).not.toContain("Edit BOT");
});
