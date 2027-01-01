import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
vi.stubGlobal("React", React);
const state = vi.hoisted(() => ({
  width: 1280,
  cursor: 0,
  hooks: [] as any[],
  storage: undefined as any,
  storageError: undefined as any,
  historyAttempts: [] as any[],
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
  useQuery: ({ queryKey }: any) => ({
    data:
      queryKey[0] === "workflow-run"
        ? state.run
        : queryKey[0] === "workflow-storage"
          ? state.storage
          : queryKey[0] === "workflow-stage-history"
            ? state.historyAttempts
            : [],
    error: queryKey[0] === "workflow-storage" ? state.storageError : undefined,
    refetch: vi.fn(),
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/lib/codex-relay-api", () => ({
  CodexRelayApiError: class extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  },
  getCodexRelayCacheIdentity: () => "test",
  getWorkflowRun: vi.fn(),
  getWorkflowStorageSummary: vi.fn(),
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
vi.mock("./WorkflowArtifactScreen", () => ({
  WorkflowArtifactScreen: ({ attemptId, index }: any) => (
    <span>
      PREVIEW {attemptId}:{index}
    </span>
  ),
}));
vi.mock("./WorkflowAggregateResult", () => ({ WorkflowAggregateResult: () => null }));
vi.mock("./WorkflowAttemptHistory", () => ({
  WorkflowAttemptHistory: ({ attempts }: any) =>
    "History versions " + attempts.map((a: any) => a.id).join(","),
}));
import { WorkflowRunDetail } from "./WorkflowRunDetail";
import { CodexRelayApiError } from "@/lib/codex-relay-api";
const render = (props: Partial<React.ComponentProps<typeof WorkflowRunDetail>> = {}) => {
  state.cursor = 0;
  state.actions = {};
  return renderToStaticMarkup(<WorkflowRunDetail id="run" {...props} />);
};
beforeEach(() => {
  state.hooks = [];
  state.width = 1280;
  state.storage = undefined;
  state.storageError = undefined;
  state.historyAttempts = [];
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

it("shows a shared stage conversation once and preserves individual task review", () => {
  const stage: any = state.run.stages[1];
  const old = structuredClone(stage);
  try {
    stage.fanout = {
      sourceStageIndex: 0,
      manifestPath: "pages.json",
      concurrencyLimit: 1,
      sessionMode: "shared",
    };
    stage.conversationId = "shared";
    stage.tasks[0].conversationId = "shared";
    stage.tasks[1].conversationId = null;
    stage.tasks[1].state = "pending";
    const initial = render();
    expect(initial).toContain("Shared-session tasks");
    expect(initial).toContain("View stage session");
    expect(initial).not.toContain("View task session");
    state.actions["P01 · Cover"]!();
    const detail = render();
    expect(detail).toContain("Open stage session");
    expect(detail).toContain("Return to collaboration");
    expect(detail).toContain("Approve task");
    expect(detail).not.toContain("P02.png");
  } finally {
    Object.assign(stage, old);
    delete stage.fanout;
    delete stage.conversationId;
  }
});

it("exposes exact blocked stage recovery above artifacts without requiring the review tab", () => {
  const stage: any = state.run.stages[1];
  const old = structuredClone(stage),
    originalState = state.run.state;
  try {
    state.run.state = "blocked";
    stage.state = "blocked";
    stage.tasks = undefined;
    stage.conversationId = "c";
    stage.attempt = {
      id: "blocked-a",
      phase: "blocked",
      threadId: "native-thread",
      turnId: "native-turn",
      reason: "Time out",
      executorKind: "agent",
      artifacts: [],
    };
    const html = render();
    expect(html).toContain("Reconcile original Codex Turn");
    expect(html).not.toContain("Resume revision");
    expect(state.actions["Acceptance"]).toBeUndefined();
    expect((render().match(/Reconcile original Codex Turn/g) ?? []).length).toBe(1);
  } finally {
    Object.assign(stage, old);
    delete stage.attempt;
    delete stage.conversationId;
    state.run.state = originalState;
  }
});

it("keeps current deliverables visible, folds upstream evidence and required outputs, and separates acceptance and history", () => {
  const stage: any = state.run.stages[2],
    upstream: any = state.run.stages[0];
  const oldStage = structuredClone(stage),
    oldUpstream = structuredClone(upstream),
    oldState = state.run.state;
  try {
    state.width = 390;
    state.run.state = "blocked";
    upstream.attempt = {
      id: "a0",
      ordinal: 1,
      phase: "terminal",
      artifacts: [{ path: "requirements.md", size: 100 }],
    };
    Object.assign(stage, {
      state: "failed",
      instructions: "Package deliverables",
      inputRefs: [{ sourceStageIndex: 0 }, { sourceStageIndex: 0, path: "requirements.md" }],
      outputFiles: ["report.pptx", "report.pdf"],
      attempt: {
        id: "a5",
        ordinal: 2,
        executorKind: "agent",
        reason: "Turn failed or required output was unavailable",
        artifacts: [{ path: "actual.pdf", size: 200 }],
      },
    });
    const props = { focusedStageId: "g5" };
    let html = render(props);
    expect(html).toContain("Stage deliverables");
    expect(html).toContain("actual.pdf");
    expect(html).toContain("Stage inputs · 1 files");
    expect(html).not.toContain("requirements.md");
    expect(html).not.toContain("report.pptx");
    expect(html).toContain("Execution failed or required deliverables were unavailable.");
    expect(html).not.toContain("Turn failed or required output was unavailable");
    expect(html).toContain("Retry stage");
    expect(html).toContain("Acceptance method");
    expect(state.actions["Acceptance"]).toBeUndefined();
    expect(html).toContain("View history");
    state.actions["Stage inputs · 1 files"]!();
    html = render(props);
    expect(html).toContain("requirements.md");
    expect(state.actions["Preview artifact requirements.md"]).toBeDefined();
    state.actions["Stage instructions"]!();
    html = render(props);
    expect(html).toContain("Required output files");
    expect(html).toContain("report.pptx");
    expect(html).toContain("actual.pdf");
    state.actions["Stage progress · 1/3"]!();
    html = render(props);
    expect((html.match(/Stage progress/g) ?? []).length).toBe(1);
    expect(html).toContain("G0 requirements");
  } finally {
    Object.keys(stage).forEach((k) => delete stage[k]);
    Object.assign(stage, oldStage);
    Object.keys(upstream).forEach((k) => delete upstream[k]);
    Object.assign(upstream, oldUpstream);
    state.run.state = oldState;
  }
});

it("only expands the acceptance row when there is a real criterion or record", () => {
  const stage: any = state.run.stages[0];
  const old = structuredClone(stage);
  try {
    Object.assign(stage, {
      requireApproval: true,
      reviewer: { criteria: "Check real source evidence" },
    });
    state.width = 390;
    const props = { focusedStageId: "g0" };
    expect(render(props)).not.toContain("Check real source evidence");
    expect(state.actions["Acceptance"]).toBeDefined();
    state.actions["Acceptance"]!();
    expect(render(props)).toContain("Check real source evidence");
  } finally {
    Object.keys(stage).forEach((k) => delete stage[k]);
    Object.assign(stage, old);
  }
});

it("puts real review candidate files before explicit approval, and only opens rejection reasons on demand", () => {
  const stage: any = state.run.stages[2];
  const old = structuredClone(stage),
    oldState = state.run.state;
  try {
    state.width = 390;
    state.run.state = "waiting_review";
    Object.assign(stage, {
      state: "waiting_review",
      requireApproval: true,
      attempt: {
        id: "review1",
        ordinal: 1,
        phase: "terminal",
        resultDigest: "digest",
        artifacts: [{ path: "candidate.pdf", size: 100 }],
      },
    });
    const props = { focusedStageId: "g5" };
    const html = render(props);
    expect(html.indexOf("candidate.pdf")).toBeLessThan(html.indexOf("Approve and advance"));
    expect(html).not.toContain("Review feedback");
    state.actions["Reject for revision"]!();
    expect(render(props)).toContain("Confirm rejection");
  } finally {
    Object.keys(stage).forEach((k) => delete stage[k]);
    Object.assign(stage, old);
    state.run.state = oldState;
  }
});

it("presents capacity and historical versions only in instance files, with original files still previewable", () => {
  state.width = 390;
  const metric = { files: 2, indexedBytes: 200 };
  state.storage = {
    inputs: metric,
    outputs: metric,
    historicalOutputs: metric,
    acceptedOutputs: metric,
    supplemental: metric,
    managed: metric,
    outputVersions: 3,
    historicalVersions: 1,
    availableBytes: 100,
    captureMaxBytes: 134217728,
    captureMaxFiles: 30,
    manualUploadMaxBytes: 8388608,
    manualUploadFileMaxBytes: 4194304,
    stageVersions: [{ stageId: "g4", total: 3, historical: 1, historicalAttemptIds: ["a0"] }],
  };
  expect(render()).not.toContain("Artifact storage");
  state.actions.title!();
  render();
  state.actions["Workspace files"]!();
  const files = render();
  expect(files).toContain("Artifact storage");
  expect(files).toContain("Workspace free space is below the capture limit");
  expect(files).toContain("Historical artifact versions");
  expect(files).toContain("P01.png");
  state.historyAttempts = [{ id: "a0" }, { id: "a1" }, { id: "failed-without-artifact" }];
  state.actions["Historical artifact versions · 1"]!();
  render();
  state.actions["View history"]!();
  const history = render();
  expect(history).toContain("History versions a0");
  expect(history).not.toContain("failed-without-artifact");
  expect(history).not.toContain("History versions a0,a1");
});

it("shows retry for actual storage errors while leaving old server 404 compatible", () => {
  state.width = 390;
  render();
  state.actions.title!();
  render();
  state.actions["Workspace files"]!();
  state.storageError = new CodexRelayApiError("network", 503, undefined);
  expect(render()).toContain("Storage statistics unavailable");
  state.storageError = new CodexRelayApiError("not found", 404, undefined);
  const old = render();
  expect(old).not.toContain("Storage statistics unavailable");
  expect(old).toContain("P01.png");
});
