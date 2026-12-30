import { expect, it } from "vitest";
import {
  workflowMatchesFilter,
  workflowBoardLane,
  workflowTemplateMatchesFilter,
  workflowTaskCounts,
  filterWorkflowTasks,
} from "./workflow-run-filter";
it("classifies actionable workflow business states independently from native session completion and push notifications", () => {
  for (const s of ["waiting_review", "waiting_manual", "waiting_script"])
    expect(workflowMatchesFilter(s, "attention")).toBe(true);
  for (const s of ["running", "paused", "draft", "pause_requested", "cancel_requested"])
    expect(workflowMatchesFilter(s, "active")).toBe(true);
  expect(workflowMatchesFilter("blocked", "attention")).toBe(false);
  expect(workflowMatchesFilter("blocked", "blocked")).toBe(true);
  expect(workflowMatchesFilter("completed", "finished")).toBe(true);
  expect(workflowMatchesFilter("cancelled", "finished")).toBe(true);
  expect(workflowMatchesFilter("waiting_review", "all")).toBe(true);
});

it("keeps pending parallel task reviews visible while other tasks execute", () => {
  expect(workflowMatchesFilter("running", "attention", 2)).toBe(true);
  expect(workflowMatchesFilter("running", "attention", 0)).toBe(false);
});
it("keeps archived terminal instances out of active lists but preserves the archive filter", () => {
  expect(workflowMatchesFilter("completed", "all", 0, true)).toBe(false);
  expect(workflowMatchesFilter("completed", "finished", 0, true)).toBe(false);
  expect(workflowMatchesFilter("completed", "archived", 0, true)).toBe(true);
  expect(workflowMatchesFilter("completed", "archived", 0, false)).toBe(false);
});
it("places each instance into one lane without drag-based state changes", () => {
  expect(workflowBoardLane("draft")).toBe("draft");
  expect(workflowBoardLane("waiting_review")).toBe("review");
  expect(workflowBoardLane("running")).toBe("running");
  expect(workflowBoardLane("blocked")).toBe("blocked");
  expect(workflowBoardLane("completed")).toBe("completed");
  expect(workflowBoardLane("completed", true)).toBe("archived");
});

it("separates active published templates, never-published drafts, and archived versions", () => {
  expect(workflowTemplateMatchesFilter({ publishedVersion: 1, archivedAt: "now" }, "all")).toBe(
    false,
  );
  expect(
    workflowTemplateMatchesFilter({ publishedVersion: 1, archivedAt: null }, "published"),
  ).toBe(true);
  expect(workflowTemplateMatchesFilter({ publishedVersion: null, archivedAt: null }, "draft")).toBe(
    true,
  );
  expect(
    workflowTemplateMatchesFilter({ publishedVersion: 1, archivedAt: "now" }, "published"),
  ).toBe(false);
  expect(
    workflowTemplateMatchesFilter({ publishedVersion: 1, archivedAt: "now" }, "archived"),
  ).toBe(true);
});

it("keeps human review visible while a run is paused", () => {
  expect(workflowMatchesFilter("paused", "attention", 1)).toBe(true);
  expect(workflowMatchesFilter("pause_requested", "attention", 1)).toBe(true);
  expect(workflowMatchesFilter("paused", "attention", 0)).toBe(false);
});

it("counts parallel task lifecycle states without double counting and preserves focused deep links", () => {
  const states = [
    "pending",
    "reserved",
    "sent_unknown",
    "acknowledged",
    "running",
    "reviewing",
    "waiting_manual",
    "waiting_script",
    "waiting_review",
    "accepted",
    "rejected",
    "failed",
    "blocked",
    "cancel_requested",
    "cancelled",
  ];
  const tasks = states.map((state) => ({ id: state, state }));
  const counts = workflowTaskCounts(tasks);
  expect(counts).toEqual({ all: 15, active: 7, review: 3, problem: 3, accepted: 1, cancelled: 1 });
  expect(filterWorkflowTasks(tasks, "review", "blocked").map((t) => t.id)).toEqual([
    "waiting_manual",
    "waiting_script",
    "waiting_review",
    "blocked",
  ]);
  expect(filterWorkflowTasks(tasks, "problem").map((t) => t.id)).toEqual([
    "rejected",
    "failed",
    "blocked",
  ]);
});
