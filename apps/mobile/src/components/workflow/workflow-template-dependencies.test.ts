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

it("lists only declared JSON manifests from eligible earlier stages", async () => {
  const { workflowManifestOptions, workflowTaskModeConfig } = await import("./workflow-task-mode");
  const stages = [
    { name: "G0", outputFiles: ["requirements.md", "pages.JSON", "sample.png"] },
    { name: "G1", outputFiles: ["notes.md"] },
    { name: "G2", outputFiles: ["later.json"] },
  ];
  const options = workflowManifestOptions(stages, 2);
  expect(options).toEqual([
    { sourceStageIndex: 0, manifestPath: "pages.JSON", label: "1. G0 / pages.JSON" },
  ]);
  expect(workflowTaskModeConfig("shared", options, undefined)).toEqual({
    sourceStageIndex: 0,
    manifestPath: "pages.JSON",
    sessionMode: "shared",
    concurrencyLimit: 1,
  });
  expect(workflowTaskModeConfig("independent", options, undefined)?.concurrencyLimit).toBe(2);
  expect(workflowTaskModeConfig("single", options, undefined)).toBeUndefined();
});
