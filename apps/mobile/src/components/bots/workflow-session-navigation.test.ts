import { describe, expect, it } from "vitest";
import { workflowSessionReturn } from "./workflow-session-navigation";

const binding = { runId: "run-a", stageId: "stage-a", attemptId: "old-version", taskId: "task-b" };

describe("workflow session return", () => {
  it("pops the original workflow page instead of growing the navigation stack", () => {
    expect(workflowSessionReturn(binding, "run-a", true)).toEqual({ action: "back" });
  });
  it("replaces a list-origin or mismatched route with the exact historical version", () => {
    for (const [origin, canGoBack] of [
      [undefined, true],
      ["run-b", true],
      ["run-a", false],
    ] as const) {
      expect(workflowSessionReturn(binding, origin, canGoBack)).toEqual({
        action: "replace",
        href: {
          pathname: "/workflow-run/[id]",
          params: { id: "run-a", stageId: "stage-a", attemptId: "old-version", taskId: "task-b" },
        },
      });
    }
  });
  it("does not manufacture a task route for a linear stage", () => {
    const { taskId: _, ...linear } = binding;
    expect(workflowSessionReturn(linear, undefined, true)).toEqual({
      action: "replace",
      href: {
        pathname: "/workflow-run/[id]",
        params: { id: "run-a", stageId: "stage-a", attemptId: "old-version" },
      },
    });
  });
});
