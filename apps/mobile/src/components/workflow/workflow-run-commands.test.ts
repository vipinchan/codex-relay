import { expect, it, vi } from "vitest";
import { bindWorkflowRunCommands } from "./workflow-run-commands";

function ports() {
  return {
    controlWorkflowRun: vi.fn(),
    decideWorkflowRun: vi.fn(),
    previewWorkflowRevision: vi.fn(),
    applyWorkflowRevision: vi.fn(),
    submitWorkflowManual: vi.fn(),
    setWorkflowRunArchived: vi.fn(),
    updateWorkflowRunMetadata: vi.fn(),
  };
}
it("binds stage and task commands to the original displayed revision and preserves reviewed revision", () => {
  const api = ports(),
    commands = bindWorkflowRunCommands(api, "r", 5);
  commands.controlWorkflowRun("retry");
  commands.controlWorkflowRun("retry-task", "task");
  commands.decideWorkflowRun({ attemptId: "a", resultDigest: "digest", decision: "approve" });
  commands.applyWorkflowRevision({ stageId: "s", expectedRevision: 4, note: "reviewed" });
  expect(api.controlWorkflowRun).toHaveBeenNthCalledWith(1, "r", "retry", 5);
  expect(api.controlWorkflowRun).toHaveBeenNthCalledWith(2, "r", "retry-task", 5, "task");
  expect(api.decideWorkflowRun).toHaveBeenCalledWith("r", {
    attemptId: "a",
    resultDigest: "digest",
    decision: "approve",
    expectedRevision: 5,
  });
  expect(api.applyWorkflowRevision).toHaveBeenCalledWith("r", {
    stageId: "s",
    expectedRevision: 4,
    note: "reviewed",
  });
});
it("prevents mutation without a loaded revision", () => {
  const api = ports(),
    commands = bindWorkflowRunCommands(api, "r");
  expect(() => commands.controlWorkflowRun("cancel")).toThrow("not loaded");
  expect(api.controlWorkflowRun).not.toHaveBeenCalled();
});
