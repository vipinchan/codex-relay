import { expect, it } from "vitest";
import { workflowInputRefsValid, type WorkflowLightStageDefinition } from "codex-relay/api-schema";
import {
  remapWorkflowDependencies,
  toggleWorkflowInput,
  workflowOutputPathIssue,
} from "./workflow-template-dependencies";
const stage = (name: string): WorkflowLightStageDefinition => ({
  name,
  instructions: name,
  requireApproval: true,
  executorKind: "manual",
});
it("preserves the selected producer identity when stages move and invalidates a deleted producer", () => {
  const a = { ...stage("A"), outputFiles: ["a.md"] };
  const b = { ...stage("B"), outputFiles: ["b.md"] };
  const c = { ...stage("C"), inputRefs: [{ sourceStageIndex: 0, path: "a.md" }] };
  const moved = remapWorkflowDependencies([a, b, c], [1, 0, 2]);
  expect(moved[2]!.inputRefs).toEqual([{ sourceStageIndex: 1, path: "a.md" }]);
  expect(workflowInputRefsValid(moved)).toBe(true);
  const deleted = remapWorkflowDependencies([a, b, c], [1, 2]);
  expect(deleted[1]!.inputRefs).toEqual([{ sourceStageIndex: -1, path: "a.md" }]);
  expect(workflowInputRefsValid(deleted)).toBe(false);
});
it("switches between file and whole-stage input without duplicate or ambiguous references", () => {
  const result = toggleWorkflowInput([{ sourceStageIndex: 0, path: "a.md" }], {
    sourceStageIndex: 0,
  });
  expect(result).toEqual([{ sourceStageIndex: 0 }]);
  const narrowed = toggleWorkflowInput(result, { sourceStageIndex: 0, path: "b.md" });
  expect(narrowed).toEqual([{ sourceStageIndex: 0, path: "b.md" }]);
  expect(toggleWorkflowInput(narrowed, { sourceStageIndex: 0, path: "b.md" })).toEqual([]);
});

it("reports early output file errors and permits normalized sibling paths", () => {
  expect(workflowOutputPathIssue([" docs/a.md ", "", "docs/b.md"])).toBeNull();
  expect(workflowOutputPathIssue(["../secret"])).toBe("invalid");
  expect(workflowOutputPathIssue(["x".repeat(501)])).toBe("invalid");
  expect(workflowOutputPathIssue(["a.md", " a.md "])).toBe("overlap");
  expect(workflowOutputPathIssue(["docs", "docs/a.md"])).toBe("overlap");
  expect(workflowOutputPathIssue(Array.from({ length: 31 }, (_, i) => "f" + i))).toBe("invalid");
});
