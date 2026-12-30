import { expect, it } from "vitest";
import { parseWorkflowAggregateResult } from "./workflow-aggregate-result";
const a = {
  key: "A",
  attemptId: "a",
  resultDigest: "a".repeat(64),
  result: "Accepted A",
  artifacts: [{ path: "report.md", size: 10, sha256: "b".repeat(64) }],
};
const b = {
  key: "B",
  attemptId: "b",
  resultDigest: "c".repeat(64),
  result: "Accepted B",
  artifacts: [],
};
it("presents ordered exact task results and artifact metadata without changing the source manifest", () => {
  const source = JSON.stringify([a, b]);
  expect(parseWorkflowAggregateResult(source)).toEqual([a, b]);
  expect(JSON.stringify(parseWorkflowAggregateResult(source))).toBe(source);
});
it("does not mislabel invalid, duplicate or incomplete manifests as task summaries", () => {
  for (const text of [
    "not json",
    JSON.stringify([]),
    JSON.stringify([a, a]),
    JSON.stringify([{ ...a, resultDigest: "invalid" }]),
    JSON.stringify([{ ...a, artifacts: [{ path: "file", size: -1, sha256: "z" }] }]),
  ]) {
    expect(parseWorkflowAggregateResult(text)).toBeNull();
  }
});
