import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
vi.stubGlobal("React", React);
const state = vi.hoisted(() => ({
  width: 1280,
  cursor: 0,
  hooks: [] as any[],
  actions: {} as Record<string, () => void>,
  run: {
    id: "run",
    name: "PPT Factory",
    revision: 52,
    state: "waiting_review",
    templateVersion: 2,
    templateName: "PPT template",
    workspacePath: "/fixture/workspace",
    description: "Only in settings",
    materialRefs: [{ path: "brief.md", size: 100 }],
    stages: [
      { id: "g0", name: "G0 requirements", state: "accepted", position: 0 },
      {
        id: "g4",
        name: "G4 production",
        state: "waiting_review",
        position: 1,
        instructions: "Make slides",
        tasks: [
          {
            id: "p1",
            key: "P01",
            name: "Cover",
            state: "waiting_review",
            conversationId: "c1",
            attempt: {
              id: "a1",
              ordinal: 1,
              resultDigest: "hash1",
              phase: "terminal",
              resultText: "long duplicate BOT reply",
              artifacts: [{ path: "P01.png", size: 100 }],
            },
          },
          {
            id: "p2",
            key: "P02",
            name: "Contents",
            state: "waiting_review",
            conversationId: "c2",
            attempt: {
              id: "a2",
              ordinal: 2,
              resultDigest: "hash2",
              phase: "terminal",
              artifacts: [{ path: "P02.png", size: 100 }],
            },
          },
        ],
      },
      { id: "g5", name: "G5 delivery", state: "pending", position: 2 },
    ],
  },
}));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof React>();
  return {
    ...actual,
    useState: (initial: any) => {
      const i = state.cursor++;
      if (!(i in state.hooks)) state.hooks[i] = typeof initial === "function" ? initial() : initial;
      return [
        state.hooks[i],
        (next: any) => {
          state.hooks[i] = typeof next === "function" ? next(state.hooks[i]) : next;
        },
      ];
    },
  };
});
vi.mock("react-native", () => ({
  View: ({ children }: any) => children,
  ScrollView: ({ children }: any) => children,
  ActivityIndicator: () => null,
  TextInput: ({ accessibilityLabel }: any) => <input aria-label={accessibilityLabel} />,
  Pressable: ({ children, accessibilityLabel, onPress }: any) => {
    if (accessibilityLabel) state.actions[accessibilityLabel] = onPress;
    return <button>{children}</button>;
  },
  useWindowDimensions: () => ({ width: state.width }),
}));
vi.mock("react-native-unistyles", () => ({
  StyleSheet: { create: (s: any) => s, hairlineWidth: 1 },
}));
vi.mock("@/components/ui/icon", () => ({ Icon: () => null }));
vi.mock("@/components/ui/text", () => ({ Text: ({ children }: any) => children }));
vi.mock("@/hooks/use-theme", () => ({ useTheme: () => ({}) }));
vi.mock("@/lib/platform-alert", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("@/components/chat/desktop-pane-router", () => ({
  useDesktopPaneRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/components/chat/workspace-layout", () => ({
  shouldShowDesktopNavigation: (w: number) => w > 900,
}));
vi.mock("@/components/bots/bot-ui", () => ({
  botText: (_zh: string, en: string) => en,
  botError: String,
  BotPage: ({ title, onTitlePress, onBack, children }: any) => {
    state.actions.title = onTitlePress;
    state.actions.back = onBack;
    return (
      <section>
        <h1>{title}</h1>
        {children}
      </section>
    );
  },
  BotPreviewTabs: ({ tabs, onSelect }: any) =>
    tabs.map((t: any) => {
      state.actions[t.label] = () => onSelect(t.id);
      return t.label;
    }),
  BotRow: ({ title, onPress, subtitle, trailing }: any) => {
    state.actions[title] = onPress;
    return (
      <div>
        {title} {subtitle} {trailing}
      </div>
    );
  },
  BotPrimaryButton: ({ label, onPress }: any) => {
    state.actions[label] = onPress;
    return <button>{label}</button>;
  },
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: any) => ({ data: queryKey[0] === "workflow-run" ? state.run : [] }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/lib/codex-relay-api", () => ({
  getCodexRelayCacheIdentity: () => "test",
  getWorkflowRun: vi.fn(),
  updateWorkflowRunMetadata: vi.fn(),
  setWorkflowRunArchived: vi.fn(),
  previewWorkflowRevision: vi.fn(),
  applyWorkflowRevision: vi.fn(),
  controlWorkflowRun: vi.fn(),
  decideWorkflowRun: vi.fn(),
  submitWorkflowManual: vi.fn(),
  listWorkflowAttempts: vi.fn(),
  listWorkflowRunEvents: vi.fn(),
}));
vi.mock("@/hooks/use-computer-operations", () => ({ useComputerOperations: (ops: any) => ops }));
vi.mock("./manual-upload-picker", () => ({ pickManualUpload: vi.fn() }));
vi.mock("./WorkflowHome", () => ({ workflowStateLabel: (s: string) => s }));
vi.mock("./WorkflowArtifactScreen", () => ({
  WorkflowArtifactScreen: ({ attemptId, index }: any) => (
    <span>
      PREVIEW {attemptId}:{index}
    </span>
  ),
}));
vi.mock("./WorkflowAggregateResult", () => ({ WorkflowAggregateResult: () => null }));
vi.mock("./WorkflowAttemptHistory", () => ({ WorkflowAttemptHistory: () => "History versions" }));
import { WorkflowRunDetail } from "./WorkflowRunDetail";
const render = (props: Partial<React.ComponentProps<typeof WorkflowRunDetail>> = {}) => {
  state.cursor = 0;
  state.actions = {};
  return renderToStaticMarkup(<WorkflowRunDetail id="run" {...props} />);
};
beforeEach(() => {
  state.hooks = [];
  state.width = 1280;
});
it("opens current stage only, then one task and its desktop file preview, and returns to the list", () => {
  const initial = render();
  expect(initial).toContain("G4 production");
  expect(initial).toContain("2 files");
  expect(initial).toContain("P01 · Cover");
  expect(initial).not.toContain("Only in settings");
  expect(initial).not.toContain("Approve task");
  expect(initial).not.toContain("long duplicate BOT reply");
  expect(initial).not.toContain("PREVIEW");
  state.actions["P01 · Cover"]!();
  const detail = render();
  expect(detail).toContain("Approve task");
  expect(detail).toContain("P01.png");
  expect(detail).not.toContain("P02.png");
  state.actions["Preview artifact P01.png"]!();
  expect(render()).toContain("PREVIEW a1:0");
  state.actions["Close preview"]!();
  expect(render()).not.toContain("PREVIEW");
  state.actions.back!();
  expect(render()).toContain("P02 · Contents");
});
it("instance title separates settings and materials from the stage view on mobile", () => {
  state.width = 390;
  expect(render()).not.toContain("G0 requirements");
  state.actions.title!();
  const detail = render();
  expect(detail).toContain("Instance details");
  expect(detail).toContain("/fixture/workspace");
  expect(detail).not.toContain("Approve task");
  state.actions["Workspace files"]!();
  const files = render();
  expect(files).toContain("brief.md");
  expect(files).toContain("P01.png");
  state.actions.back!();
  expect(render()).toContain("P02 · Contents");
});
it("never opens live approval controls when following an old attempt link", () => {
  const html = render({
    focusedStageId: "g4",
    focusedTaskId: "p1",
    focusedAttemptId: "old",
    focusedReview: true,
  });
  expect(html).toContain("History versions");
  expect(html).not.toContain("Approve task");
  expect(html).not.toContain("P01.png");
});
