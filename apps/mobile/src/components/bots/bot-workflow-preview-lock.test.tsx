import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.stubGlobal("React", React);
const state = vi.hoisted(() => ({ workflow: true, group: false, binding: true }));
vi.mock("react-native", () => ({
  ActivityIndicator: () => null,
  Platform: { select: (v: { default: unknown }) => v.default },
  Alert: { alert: vi.fn() },
  Pressable: ({ children }: { children: React.ReactNode }) => children,
  ScrollView: ({ children }: { children: React.ReactNode }) => children,
  View: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("react-native-unistyles", () => ({ StyleSheet: { create: () => ({}) } }));
vi.mock("@/components/ui/text", () => ({
  Text: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/ui/icon", () => ({ Icon: () => null }));
vi.mock("@/hooks/use-theme", () => ({ useTheme: () => ({}) }));
vi.mock("@/hooks/use-computer-operations", () => ({ useComputerOperations: (x: unknown) => x }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({}),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data:
      queryKey[0] === "bot-conversation"
        ? {
            id: "conversation",
            kind: state.group ? "group" : "direct",
            name: "Fixture group",
            botId: "bot",
            workspacePath: "/fixture",
            workflow:
              state.workflow && !state.group
                ? { runId: "run", stageId: "stage", attemptId: "attempt" }
                : undefined,
            preferences: { model: "fixture" },
          }
        : queryKey[0] === "bot-definition"
          ? {
              status: "valid",
              definition: {
                name: "FixtureRoleHeader",
                instructions: "role",
                preferredSkills: [],
                preferredPlugins: [],
              },
              revision: "revision",
              path: "/fixture",
              content: "body",
            }
          : queryKey[0] === "workflow-run"
            ? { name: "Fixture pipeline", stages: [{ id: "stage", name: "Fixture stage" }] }
            : queryKey[0] === "session-bindings"
              ? state.binding
                ? [
                    {
                      kind: "group",
                      conversationId: "conversation",
                      botId: "member",
                      threadId: "member-thread",
                      workspacePath: "/fixture/member",
                      botName: "Fixture member",
                    },
                  ]
                : []
              : { runtimeState: "idle", threadId: "thread", next: {}, active: {} },
  }),
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn() }, useFocusEffect: () => {} }));
vi.mock("@/lib/codex-relay-api", () => ({
  getCodexRelayCacheIdentity: () => "fixture",
  getBotConversation: vi.fn(),
  getBotConversationRuntime: vi.fn(),
  getBotDefinition: vi.fn(),
  getWorkflowRun: vi.fn(),
  listBotSessionBindings: vi.fn(),
  resetBotConversationContext: vi.fn(),
  resetBotConversationPreferences: vi.fn(),
  updateBot: vi.fn(),
}));
vi.mock("@/components/chat/workspace-preview/FileWorkspacePreviewTab", () => ({
  FileWorkspacePreviewTab: () => null,
}));
vi.mock("@/components/chat/workspace-preview/MarkdownWorkspacePreviewTab", () => ({
  MarkdownWorkspacePreviewTab: () => null,
}));
vi.mock("./BotGroupSettingsScreen", () => ({
  BotGroupSettingsScreen: () => "GROUP ROOT SETTINGS",
}));
vi.mock("./BotDefinitionPreview", () => ({
  BotConfigurationRow: () => null,
  BotPreferredCapabilities: () => null,
  BotRolePreview: () => null,
  BotPreviewDisclosure: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./bot-ui", () => ({
  BotPage: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div>
      {title}
      {children}
    </div>
  ),
  BotPreviewTabs: () => null,
  BotRow: ({ title, subtitle }: { title: string; subtitle?: string }) =>
    React.createElement("div", null, title, subtitle),
  botError: String,
  botText: (_: string, en: string) => en,
}));
import { BotPreviewScreen } from "./BotPreviewScreen";
it("removes edit, promote and context reset actions from Workflow previews without changing independent BOT actions", () => {
  state.workflow = true;
  const locked = renderToStaticMarkup(<BotPreviewScreen conversationId="conversation" />);
  for (const label of [
    "Edit BOT settings",
    "Edit source",
    "Restore BOT defaults",
    "Set current settings as BOT defaults",
    "Restart execution context",
  ])
    expect(locked).not.toContain(label);
  expect(locked).not.toContain("Bound session settings are read-only");
  expect(locked.match(/FixtureRoleHeader/g)).toHaveLength(1);
  expect(locked).toContain("Associated BOT");
  expect(locked).toContain("Associated Workflow instance");
  expect(locked).toContain("Fixture pipeline · Fixture stage");
  state.workflow = false;
  const independent = renderToStaticMarkup(<BotPreviewScreen conversationId="conversation" />);
  for (const label of [
    "Edit BOT settings",
    "Edit source",
    "Restore BOT defaults",
    "Set current settings as BOT defaults",
    "Restart execution context",
  ])
    expect(independent).toContain(label);
  expect(independent).toContain("FixtureRoleHeader");
  expect(independent).toContain("Associated BOT");
  expect(independent).not.toContain("Associated Workflow instance");
});

it("shows the same session configuration for an exact Group member and retains separate Group root settings", () => {
  state.group = true;
  const member = renderToStaticMarkup(
    <BotPreviewScreen
      conversationId="conversation"
      memberBotId="member"
      memberThreadId="member-thread"
    />,
  );
  expect(member).toContain("Session settings");
  expect(member).toContain("Associated BOT");
  expect(member).toContain("Associated Workflow instance");
  expect(member).toContain("Fixture group · Group");
  expect(member).not.toContain("GROUP ROOT SETTINGS");
  expect(member.match(/FixtureRoleHeader/g)).toHaveLength(1);
  expect(member).not.toContain("Bound session settings are read-only");
  expect(member).not.toContain("Restart execution context");
  expect(member).not.toContain("Edit BOT settings");
  state.binding = false;
  const stale = renderToStaticMarkup(
    <BotPreviewScreen
      conversationId="conversation"
      memberBotId="member"
      memberThreadId="wrong-thread"
    />,
  );
  expect(stale).toContain("BOT association unconfirmed");
  expect(stale).not.toContain("Edit BOT settings");
  expect(renderToStaticMarkup(<BotPreviewScreen conversationId="conversation" />)).toContain(
    "GROUP ROOT SETTINGS",
  );
  state.group = false;
  state.binding = true;
});
