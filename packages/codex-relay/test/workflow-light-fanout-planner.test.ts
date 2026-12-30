import { expect, it } from "vitest";
import {
  parseFanoutManifest,
  fanInCandidate,
  planFanout,
  type FanoutTaskSlot,
} from "../src/workflow-light-fanout.js";
it("parses a bounded accepted-input task manifest with stable unique keys and relative declared files", () => {
  const task = {
    key: "P01",
    name: "Cover",
    instructions: "Build cover",
    outputFiles: ["cover.png"],
  };
  expect(parseFanoutManifest(JSON.stringify({ tasks: [task] })).tasks[0]).toEqual(task);
  expect(() =>
    parseFanoutManifest(JSON.stringify({ tasks: [task, { ...task, key: "p01" }] })),
  ).toThrow();
  expect(() =>
    parseFanoutManifest(JSON.stringify({ tasks: [{ ...task, outputFiles: ["../private"] }] })),
  ).toThrow();
  expect(() =>
    parseFanoutManifest(JSON.stringify({ tasks: [{ ...task, credential: "secret" }] })),
  ).toThrow();
});
it("schedules only independent pending task identities under the bound and does not gate the entire stage early", () => {
  const slots: FanoutTaskSlot[] = [
    { key: "a", state: "acknowledged" },
    { key: "b", state: "waiting_review" },
    { key: "c", state: "pending" },
    { key: "d", state: "pending" },
  ];
  expect(planFanout(slots, 2)).toMatchObject({ ready: ["c"], active: 1, canAdvance: false });
  expect(planFanout(slots, 1).ready).toEqual([]);
  expect(
    planFanout(
      slots.map((s) => ({ ...s, state: "accepted" })),
      2,
    ),
  ).toMatchObject({ state: "accepted", canAdvance: true });
});
it("holds unknown execution, pause, cancellation and explicit rejection without requeueing accepted siblings", () => {
  const slots: FanoutTaskSlot[] = [
    { key: "a", state: "accepted" },
    { key: "b", state: "sent_unknown" },
    { key: "c", state: "pending" },
  ];
  expect(planFanout(slots, 4)).toMatchObject({
    state: "blocked",
    ready: [],
    active: 1,
    accepted: 1,
    canAdvance: false,
  });
  expect(planFanout(slots, 4, "paused")).toMatchObject({ state: "pause_requested", ready: [] });
  expect(planFanout(slots, 4, "cancel_requested")).toMatchObject({
    state: "cancel_requested",
    ready: [],
  });
  expect(
    planFanout(
      [
        { key: "a", state: "accepted" },
        { key: "b", state: "rejected" },
        { key: "c", state: "pending" },
      ],
      3,
    ).ready,
  ).toEqual([]);
});

it("never advances a completed group while paused or cancelled, and keeps unresolved blocked receipts live", () => {
  const accepted: FanoutTaskSlot[] = [{ key: "a", state: "accepted" }];
  expect(planFanout(accepted, 2, "paused")).toMatchObject({ state: "paused", canAdvance: false });
  expect(planFanout(accepted, 2, "cancel_requested")).toMatchObject({
    state: "cancelled",
    canAdvance: false,
  });
  expect(planFanout([{ key: "a", state: "blocked" }], 2, "cancel_requested")).toMatchObject({
    state: "cancel_requested",
    active: 1,
    canAdvance: false,
  });
});

it("aggregates only exact accepted task attempts and declared artifacts, independent of completion order", () => {
  const manifest = parseFanoutManifest(
    JSON.stringify({
      tasks: [
        { key: "a", name: "A", instructions: "A", outputFiles: ["a.png"] },
        { key: "b", name: "B", instructions: "B" },
      ],
    }),
  );
  const a = {
    key: "a",
    state: "accepted" as const,
    attemptId: "A1",
    resultDigest: "a".repeat(64),
    artifacts: [{ path: "a.png", size: 10, sha256: "c".repeat(64) }],
  };
  const b = {
    key: "b",
    state: "accepted" as const,
    attemptId: "B1",
    resultDigest: "b".repeat(64),
    artifacts: [],
  };
  expect(fanInCandidate(manifest, [b, a])).toEqual(fanInCandidate(manifest, [a, b]));
  expect(fanInCandidate(manifest, [a, { ...b, attemptId: "B2" }]).digest).not.toBe(
    fanInCandidate(manifest, [a, b]).digest,
  );
  expect(() => fanInCandidate(manifest, [a, { ...b, state: "waiting_review" }])).toThrow();
  expect(() => fanInCandidate(manifest, [a])).toThrow();
  expect(() => fanInCandidate(manifest, [{ ...a, artifacts: [] }, b])).toThrow();
});

it("validates fan-out output contracts with the same path rules as normal stages before scheduling", () => {
  const task = { key: "P01", name: "Cover", instructions: "Build cover" };
  const parse = (outputFiles: string[]) =>
    parseFanoutManifest(JSON.stringify({ tasks: [{ ...task, outputFiles }] })).tasks[0]
      ?.outputFiles;
  expect(parse([" docs/report.md ", "docs/notes.md"])).toEqual(["docs/report.md", "docs/notes.md"]);
  for (const invalid of [
    ["   "],
    ["x".repeat(501)],
    ["report.md", " report.md "],
    ["report", "report/page.md"],
    ["report/page.md", "report"],
  ])
    expect(() => parse(invalid)).toThrow(/too_small|too_big|Declared output files/);
});
