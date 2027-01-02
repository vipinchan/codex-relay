vi.mock("@/components/chat/DesktopWorkspaceShell", () => ({
  DesktopWorkspaceShell: ({
    children,
    sidebar,
  }: {
    children: React.ReactNode;
    sidebar: (collapsed: boolean) => React.ReactNode;
  }) => (
    <>
      {sidebar(false)}
      {children}
    </>
  ),
}));
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  collapsed: new Set<string>(),
  mode: "runs",
  desktop: false,
  category: "all",
  pane: [] as unknown[],
  showExternal: true,
  push: vi.fn(),
  navigate: vi.fn(),
  query: "",
  runFilter: "all",
  workflowProtocol: 1 as number | undefined,
  actions: {} as Record<string, () => void>,
}));
vi.stubGlobal("React", React);
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof React>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (typeof initial === "function" && initial() instanceof Set) {
        return [
          state.collapsed,
          (update: (value: Set<string>) => Set<string>) => {
            state.collapsed = update(state.collapsed);
          },
        ];
      }
      if (typeof initial === "function" && initial() === "all")
        return [
          state.category,
          (next: string) => {
            state.category = next;
          },
        ];
      if (typeof initial === "function" && Array.isArray(initial()))
        return [
          state.pane,
          (next: any) => {
            state.pane = typeof next === "function" ? next(state.pane) : next;
          },
        ];
      if (initial === "all" && state.mode === "runs")
        return [
          state.runFilter,
          (next: string) => {
            state.runFilter = next;
          },
        ];
      if (initial === "runs")
        return [
          state.mode,
          (value: string) => {
            state.mode = value;
          },
        ];
      if (initial === "")
        return [
          state.query,
          (value: string) => {
            state.query = value;
          },
        ];
      return actual.useState(initial);
    },
  };
});
vi.mock("react-native", () => ({
  ActivityIndicator: () => null,
  Pressable: ({ children, accessibilityLabel, accessibilityState, disabled, onPress }: any) => {
    if (accessibilityLabel) state.actions[accessibilityLabel] = onPress;
    return (
      <button disabled={disabled} aria-expanded={accessibilityState?.expanded}>
        {children}
      </button>
    );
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
vi.mock("expo-router", () => ({ router: { push: state.push, navigate: state.navigate } }));
vi.mock("@/components/chat/desktop-navigation-context", () => ({
  useDesktopNavigation: () => (state.desktop ? { sidebarCollapsed: false } : undefined),
}));
vi.mock("@/components/chat/DesktopNavigationRail", () => ({ DesktopNavigationRail: () => null }));
vi.mock("./DesktopWorkflowTable", () => ({
  DesktopWorkflowTable: ({ rows }: any) =>
    rows.map((row: any) => {
      state.actions[row.cells[0]] = row.onOpen;
      return row.cells[0];
    }),
}));
vi.mock("@/components/ui/icon", () => ({
  Icon: ({ name }: { name: string }) => <span data-icon={name} />,
}));
vi.mock("@/components/ui/text", () => ({ Text: ({ children }: any) => children }));
vi.mock("@/components/ui/searchable-list-header", () => ({
  SearchableListHeader: ({ rightAction }: any) => rightAction,
}));
vi.mock("@/components/bots/bot-ui", () => ({
  botText: (_zh: string, en: string) => en,
  botError: String,
}));
vi.mock("@/hooks/use-theme", () => ({ useTheme: () => ({}) }));
vi.mock("@/hooks/use-computer-operations", () => ({ useComputerOperations: () => ({}) }));
vi.mock("@/lib/codex-relay-api", () => ({
  getCodexRelayCacheIdentity: () => "test",
  hasCodexRelaySession: () => true,
  getVersion: vi.fn(),
  listWorkflowRuns: vi.fn(),
  listWorkflowTemplates: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data:
      queryKey[0] === "workflow-protocol"
        ? { workflowProtocol: state.workflowProtocol }
        : queryKey[0] === "workflow-runs"
          ? [
              {
                id: "r",
                name: "Alpha Pipeline Run",
                templateName: "Example",
                templateVersion: 1,
                workspacePath: "/fixture",
                stages: [],
                state: "completed",
              },
            ]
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

vi.mock("./WorkflowPaneScreen", () => ({
  WorkflowPaneScreen: ({ route }: any) => (
    <span>
      Right pane: {route.pathname} {route.params.id}
    </span>
  ),
}));
import { WorkflowHome } from "./WorkflowHome";
const render = () => renderToStaticMarkup(<WorkflowHome />);

beforeEach(() => {
  state.workflowProtocol = 1;
  state.collapsed = new Set();
  state.mode = "runs";
  state.desktop = false;
  state.category = "all";
  state.pane = [];
  state.push.mockClear();
  state.query = "";
  state.runFilter = "all";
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

it("filters both instances and templates with three stable sidebar categories", () => {
  state.desktop = true;
  let html = render();
  expect(html).toContain("All");
  expect(html).toContain("Workflows");
  expect(html).toContain("Group collaboration");
  expect(html).toContain('data-icon="users"');
  expect(html).toContain("Alpha Pipeline Run");
  expect(html).toContain("Group runs visible");
  state.actions["Group collaboration"]();
  html = render();
  expect(html).not.toContain("Alpha Pipeline Run");
  expect(html).toContain("Group runs visible");
  state.mode = "templates";
  html = render();
  expect(html).toContain("Group templates visible");
  expect(html).not.toContain("Alpha Pipeline Template");
  state.actions["Workflows"]();
  html = render();
  expect(html).toContain("Alpha Pipeline Template");
  expect(html).not.toContain("Group templates visible");
});
it("opens a Pipeline run in the right pane without replacing the desktop workspace", () => {
  state.desktop = true;
  render();
  state.actions["Alpha Pipeline Run"]();
  const html = render();
  expect(html).toContain("Right pane: /workflow-run/[id] r");
  expect(html).toContain("Workflow management");
  expect(html).not.toContain("Alpha Pipeline Run");
  expect(state.push).not.toHaveBeenCalled();
});

it("places run counts under the Pipeline heading and never hides Group instances when filtering Pipeline", () => {
  state.desktop = true;
  let html = render();
  expect(html).toContain("Completed 1");
  expect(html).toContain("Running 0");
  expect(html.indexOf("Pipeline instances")).toBeLessThan(html.indexOf("Running 0"));
  state.actions["Running 0"]();
  html = render();
  expect(html).not.toContain("Alpha Pipeline Run");
  expect(html).toContain("Completed 1");
  expect(html).toContain("Group runs visible");
});

it("does not offer Workflow mutations on an old or incompatible Relay", () => {
  for (const incompatible of [undefined, 2]) {
    state.workflowProtocol = incompatible;
    const markup = render();
    expect(markup).toContain("Workflow unavailable");
    expect(markup).toContain("Return to conversations");
    expect(markup).toContain("Check again");
    expect(markup).not.toContain("All instances");
    expect(markup).not.toContain("Show templates");
    expect(markup).not.toContain("Alpha Pipeline Run");
    expect(markup).not.toContain("Group runs visible");
  }
});
