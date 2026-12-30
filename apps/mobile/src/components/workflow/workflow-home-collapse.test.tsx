import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  collapsed: new Set<string>(),
  mode: "runs",
  query: "",
  actions: {} as Record<string, () => void>,
}));
vi.stubGlobal("React", React);
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof React>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (typeof initial === "function" && initial() instanceof Set) {
        return [state.collapsed, (update: (value: Set<string>) => Set<string>) => {
          state.collapsed = update(state.collapsed);
        }];
      }
      if (initial === "runs") return [state.mode, (value: string) => { state.mode = value; }];
      if (initial === "") return [state.query, (value: string) => { state.query = value; }];
      return actual.useState(initial);
    },
  };
});
vi.mock("react-native", () => ({
  ActivityIndicator: () => null,
  Pressable: ({ children, accessibilityLabel, accessibilityState, disabled, onPress }: any) => {
    if (accessibilityLabel) state.actions[accessibilityLabel] = onPress;
    return <button disabled={disabled} aria-expanded={accessibilityState?.expanded}>{children}</button>;
  },
  ScrollView: ({ children }: any) => children,
  TextInput: () => null,
  View: ({ children }: any) => children,
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: any) => children,
}));
vi.mock("react-native-unistyles", () => ({
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@/components/chat/desktop-navigation-context", () => ({ useDesktopNavigation: () => false }));
vi.mock("@/components/chat/DesktopNavigationRail", () => ({ DesktopNavigationRail: () => null }));
vi.mock("./DesktopWorkflowTable", () => ({ DesktopWorkflowTable: () => null }));
vi.mock("@/components/ui/icon", () => ({ Icon: () => null }));
vi.mock("@/components/ui/text", () => ({ Text: ({ children }: any) => children }));
vi.mock("@/components/ui/searchable-list-header", () => ({
  SearchableListHeader: ({ rightAction }: any) => rightAction,
}));
vi.mock("@/components/bots/bot-ui", () => ({ botText: (_zh: string, en: string) => en, botError: String }));
vi.mock("@/hooks/use-theme", () => ({ useTheme: () => ({}) }));
vi.mock("@/hooks/use-computer-operations", () => ({ useComputerOperations: () => ({}) }));
vi.mock("@/lib/codex-relay-api", () => ({
  getCodexRelayCacheIdentity: () => "test",
  hasCodexRelaySession: () => true,
  listWorkflowRuns: vi.fn(),
  listWorkflowTemplates: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === "workflow-runs"
      ? [{ id: "r", name: "Alpha Pipeline Run", templateName: "Example", templateVersion: 1,
          workspacePath: "/fixture", stages: [], state: "completed" }]
      : [{ id: "t", name: "Alpha Pipeline Template", publishedVersion: 1, stages: [] }],
  }),
}));
vi.mock("./WorkflowGroups", () => ({
  WorkflowGroups: ({ collapsed, onToggleCollapse }: any) => {
    state.actions["Group runs"] = onToggleCollapse;
    return collapsed ? null : "Group runs visible";
  },
  WorkflowGroupTemplates: ({ collapsed, onToggleCollapse }: any) => {
    state.actions["Group templates"] = onToggleCollapse;
    return collapsed ? null : "Group templates visible";
  },
}));

import { WorkflowHome } from "./WorkflowHome";
const render = () => renderToStaticMarkup(<WorkflowHome />);

beforeEach(() => {
  state.collapsed = new Set();
  state.mode = "runs";
  state.query = "";
  state.actions = {};
});

it("independently collapses instance sections and preserves separate template disclosure state", () => {
  expect(render()).toContain("Alpha Pipeline Run");
  state.actions["Workflow instances, 1"]();
  const collapsed = render();
  expect(collapsed).not.toContain("Alpha Pipeline Run");
  expect(collapsed).toContain("Group runs visible");
  expect(collapsed).toContain('aria-expanded="false"');
  expect(state.actions["New Pipeline instance"]).toBeTypeOf("function");
  state.actions["Group runs"]();
  expect(render()).not.toContain("Group runs visible");

  state.mode = "templates";
  expect(render()).toContain("Alpha Pipeline Template");
  state.actions["Workflow templates, 1"]();
  const templatesCollapsed = render();
  expect(templatesCollapsed).not.toContain("Alpha Pipeline Template");
  expect(templatesCollapsed).toContain("Group templates visible");
  expect(state.actions["Import Pipeline template"]).toBeTypeOf("function");
  expect(state.actions["New Pipeline template"]).toBeTypeOf("function");
  state.actions["Group templates"]();
  expect(render()).not.toContain("Group templates visible");

  state.mode = "runs";
  expect(render()).not.toContain("Alpha Pipeline Run");
  state.actions["Workflow instances, 1"]();
  expect(render()).toContain("Alpha Pipeline Run");
  expect(render()).not.toContain("Group runs visible");
});

it("temporarily expands search results without losing the collapsed preference", () => {
  render();
  state.actions["Workflow instances, 1"]();
  state.query = "alpha";
  expect(render()).toContain("Alpha Pipeline Run");
  state.query = "";
  expect(render()).not.toContain("Alpha Pipeline Run");
});
