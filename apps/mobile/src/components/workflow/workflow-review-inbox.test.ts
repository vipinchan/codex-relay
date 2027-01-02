import { expect, it } from "vitest";
import { workflowReviewInbox } from "./workflow-review-inbox";
import type { WorkflowLightRun } from "codex-relay/api-schema";
const attempt = (id: string, extra = {}) => ({
  id,
  ordinal: 1,
  phase: "terminal",
  resultDigest: "hash",
  decision: null,
  ...extra,
});
const stage = (id: string, extra = {}) => ({
  id,
  name: "Stage",
  state: "waiting_review",
  attempt: attempt(id + "-attempt"),
  ...extra,
});
const run = (id: string, extra = {}) =>
  ({
    id,
    name: "Same name",
    state: "waiting_review",
    stages: [stage(id + "-stage")],
    ...extra,
  }) as unknown as WorkflowLightRun;
it("selects exact current pending attempts and excludes archived, cancelled, superseded or already decided results", () => {
  const a = run("a", {
    stages: [
      stage("s", {
        tasks: [
          { id: "t", name: "Task", state: "waiting_review", attempt: attempt("ta") },
          {
            id: "bad",
            name: "Old",
            state: "waiting_review",
            attempt: attempt("old", { supersededAt: "old" }),
          },
        ],
      }),
    ],
  });
  expect(
    workflowReviewInbox([
      a,
      run("b"),
      run("c", { archivedAt: "old" }),
      run("d", { state: "cancelled" }),
      run("e", { stages: [stage("e-s", { attempt: attempt("old", { decision: "approve" }) })] }),
    ]).map((x) => [x.runId, x.stageId, x.taskId, x.attemptId]),
  ).toEqual([
    ["a", "s", undefined, "s-attempt"],
    ["a", "s", "t", "ta"],
    ["b", "b-stage", undefined, "b-stage-attempt"],
  ]);
  expect(workflowReviewInbox([a, run("b")], "b").map((x) => x.runId)).toEqual(["b"]);
});
