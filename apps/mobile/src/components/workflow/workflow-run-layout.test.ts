import { describe, expect, it } from "vitest";
import {
  currentWorkflowStage,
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
