import { describe, expect, it } from "vitest";
import {
  currentWorkflowStage,
  filterWorkflowHistory,
  stageArtifactCount,
  selectedWorkflowTask,
} from "./workflow-run-layout";
const stages = [
  { id: "g0", state: "accepted", tasks: [] },
  {
    id: "g1",
    state: "waiting_review",
    tasks: [
      { id: "t1", attempt: { artifacts: [{}, {}] } },
      { id: "t2", attempt: { artifacts: [{}] } },
    ],
  },
  { id: "g2", state: "pending", tasks: [] },
];
describe("workflow run layout", () => {
  it("follows the current stage unless a valid historical selection is made", () => {
    expect(currentWorkflowStage(stages)?.id).toBe("g1");
    expect(currentWorkflowStage(stages, "g0")?.id).toBe("g0");
    expect(currentWorkflowStage(stages, "missing")?.id).toBe("g1");
  });
  it("counts child artifacts even with no parent attempt", () => {
    expect(stageArtifactCount(stages[1]!)).toBe(3);
    expect(stageArtifactCount({ attempt: { artifacts: [{}] }, tasks: stages[1]!.tasks })).toBe(4);
  });
  it("never selects a task from a different stage and defaults to the list", () => {
    expect(selectedWorkflowTask(stages[1]!.tasks, undefined)).toBeUndefined();
    expect(selectedWorkflowTask(stages[0]!.tasks, "t1")).toBeUndefined();
    expect(selectedWorkflowTask(stages[1]!.tasks, "t2")?.id).toBe("t2");
  });
});

it("historical artifact list excludes current attempts and empty failures by exact indexed IDs", () => {
  const items = [
    { id: "a0", taskKey: "P01" },
    { id: "a1", taskKey: "P01" },
    { id: "a2", taskKey: "P02" },
    { id: "a3" },
  ];
  expect(filterWorkflowHistory(items, undefined, ["a0"])).toEqual([items[0]]);
  expect(filterWorkflowHistory(items, "P01")).toEqual([items[0], items[1]]);
  expect(filterWorkflowHistory(items, undefined, [])).toEqual([]);
  expect(filterWorkflowHistory(items)).toEqual(items);
});
