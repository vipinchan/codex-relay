import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ actions: {} as Record<string, () => void>, push: vi.fn() }));
vi.stubGlobal("React", React);
vi.mock("./template-file-io", () => ({
  exportTemplateJson: async () => {},
  pickTemplateJson: async () => undefined,
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn() }));
vi.mock("react-native", () => ({
  View: ({ children }: { children: React.ReactNode }) => children,
  ScrollView: () => null,
  TextInput: () => null,
  Pressable: ({
    children,
    accessibilityLabel,
    onPress,
  }: {
    children: React.ReactNode;
    accessibilityLabel: string;
    onPress: () => void;
  }) => {
    state.actions[accessibilityLabel] = onPress;
    return children;
  },
}));
vi.mock("@/components/ui/icon", () => ({ Icon: () => null }));
vi.mock("@/components/ui/text", () => ({
  Text: ({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) => (
    <span style={style}>{children}</span>
  ),
}));
vi.mock("@/hooks/use-theme", () => ({ useTheme: () => ({}) }));
vi.mock("@/hooks/use-computer-operations", () => ({ useComputerOperations: () => ({}) }));
vi.mock("@/components/chat/NewChatWorkspaceScreen", () => ({ NewChatWorkspaceScreen: () => null }));
vi.mock("@/lib/codex-relay-api", () => ({
  createBotConversation: () => undefined,
  getCodexRelayCacheIdentity: () => "test",
  listBotConversations: () => undefined,
  listBots: () => undefined,
  listWorkflowGroupTemplates: () => undefined,
}));
vi.mock("expo-router", () => ({ router: { push: state.push } }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({}),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data:
      queryKey[0] === "bots"
        ? [{ id: "b", name: "Editor" }]
        : queryKey[0] === "workflow-group-templates"
          ? [{ id: "template-original", name: "Team Template", botIds: ["b"], publishedVersion: 1 }]
          : [
              {
                id: "group-original",
                kind: "group",
                name: "Team",
                workspacePath: "/fixture",
                botIds: ["b"],
              },
              { id: "ordinary", kind: "direct", name: "Direct", botIds: ["b"] },
            ],
  }),
}));
vi.mock("@/components/bots/bot-ui", () => ({
  BotPage: () => null,
  botError: String,
  botText: (_zh: string, en: string) => en,
  BotRow: ({ title, onPress }: { title: string; onPress: () => void }) => {
    state.actions[title] = onPress;
    return title;
  },
  BotPrimaryButton: ({ label, onPress }: { label: string; onPress: () => void }) => {
    state.actions[label] = onPress;
    return label;
  },
}));
import { WorkflowGroups, WorkflowGroupTemplates } from "./WorkflowGroups";
it("moves existing Group entries without changing their IDs; direct BOT chats stay excluded", () => {
  const html = renderToStaticMarkup(<WorkflowGroups paired term="editor" />);
  expect(html).toContain("Team");
  expect(html).not.toContain("Direct");
  state.actions.Team();
  expect(state.push).toHaveBeenCalledWith({
    pathname: "/bot-chat/[conversationId]",
    params: { conversationId: "group-original" },
  });
  state.actions["New Group instance"]();
  expect(state.push).toHaveBeenCalledWith("/workflow-group/new");
});

it("collapses group instance cards without hiding the create action or section count", () => {
  const toggle = vi.fn();
  const html = renderToStaticMarkup(
    <WorkflowGroups paired term="" collapsed onToggleCollapse={toggle} />,
  );
  expect(html).toContain("Group collaboration instances");
  expect(html).not.toContain("Team");
  state.actions["Group collaboration instances, 1"]();
  expect(toggle).toHaveBeenCalledOnce();
  state.actions["New Group instance"]();
  expect(state.push).toHaveBeenCalledWith("/workflow-group/new");
});

it("collapses group templates independently without hiding creation", () => {
  const toggle = vi.fn();
  const html = renderToStaticMarkup(
    <WorkflowGroupTemplates paired term="" collapsed onToggleCollapse={toggle} />,
  );
  expect(html).toContain("Group · Templates");
  expect(html).not.toContain("Team Template");
  state.actions["Group · Templates, 1"]();
  expect(toggle).toHaveBeenCalledOnce();
  state.actions["New Group template"]();
  expect(state.push).toHaveBeenCalledWith("/workflow-group/template");
  expect(
    renderToStaticMarkup(
      <WorkflowGroupTemplates paired term="" collapsed={false} onToggleCollapse={toggle} />,
    ),
  ).toContain("Team Template");
});

it("routes Group instances and templates through the existing desktop content pane", async () => {
  const { DesktopPaneRouterProvider } = await import("@/components/chat/desktop-pane-router");
  const panePush = vi.fn();
  const native = (await import("expo-router")).router;
  renderToStaticMarkup(
    <DesktopPaneRouterProvider value={{ ...native, push: panePush }}>
      <WorkflowGroups paired term="" />
      <WorkflowGroupTemplates paired term="" />
    </DesktopPaneRouterProvider>,
  );
  state.actions.Team();
  expect(panePush).toHaveBeenLastCalledWith({
    pathname: "/bot-chat/[conversationId]",
    params: { conversationId: "group-original" },
  });
  state.actions["Team Template"]();
  expect(panePush).toHaveBeenLastCalledWith({
    pathname: "/workflow-group/template",
    params: { id: "template-original" },
  });
});

it("centers the Group instance empty state consistently with Pipeline", () => {
  const html = renderToStaticMarkup(<WorkflowGroups paired term="missing" />);
  expect(html).toMatch(/text-align:center[^>]*>No matching Group instances/);
});
