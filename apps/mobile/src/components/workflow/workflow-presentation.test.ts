import { describe, expect, it } from "vitest";
import {
  artifactViewKind,
  formatWorkflowEvent,
  formatArtifactSize,
  workflowStageNextAction,
  workflowStageProgressColor,
} from "./workflow-presentation";
describe("workflow presentation", () => {
  const base = {
    id: 1,
    revision: 6,
    type: "human_decision",
    fromState: null,
    toState: null,
    stageId: "stage",
    attemptId: "attempt",
    detail: {
      decision: "approve",
      resultDigest: "a".repeat(64),
      actorRole: "human",
      reason: "Looks good",
    },
    createdAt: "2026-12-28T22:57:45.737Z",
  };
  it("shows a human approval as a business event, not a JSON record or a digest", () => {
    const p = formatWorkflowEvent(base, { stage: "Native script" }, false);
    expect(p.title).toBe("Human approval passed");
    expect(p.stage).toBe("Native script");
    expect(p.reason).toBe("Looks good");
    expect(p.tone).toBe("success");
    expect(JSON.stringify(p)).not.toContain(base.detail.resultDigest);
    expect(p.time).not.toContain("T22:57");
  });
  it("distinguishes completed, blocked, cancelled and rejected events without inventing success", () => {
    expect(
      formatWorkflowEvent({ ...base, type: "state", toState: "completed", detail: null }, {}, false)
        .title,
    ).toBe("Workflow completed");
    expect(
      formatWorkflowEvent({ ...base, type: "state", toState: "blocked", detail: null }, {}, false)
        .tone,
    ).toBe("danger");
    expect(
      formatWorkflowEvent(
        { ...base, detail: { decision: "reject", reason: "Fix this" } },
        {},
        false,
      ).title,
    ).toBe("Human approval rejected");
    expect(
      formatWorkflowEvent({ ...base, type: "unexpected_internal_event", detail: null }, {}, false)
        .title,
    ).toBe("Workflow activity");
  });
  it("distinguishes automatic execution, user review and collaboration", () => {
    expect(workflowStageNextAction("waiting_review")[0]).toContain("审核");
    expect(workflowStageNextAction("waiting_collaboration")[0]).toContain("会话");
    expect(workflowStageNextAction("running")[0]).toContain("等待");
    expect(workflowStageNextAction("accepted")[0]).toContain("已验收");
  });
  it("uses one consistent progress palette for accepted, failed and unfinished stages", () => {
    const theme = { successStrong: "green", dangerStrong: "red", borderStrong: "gray" };
    expect(workflowStageProgressColor("accepted", theme)).toBe("green");
    for (const state of ["failed", "blocked", "rejected"]) {
      expect(workflowStageProgressColor(state, theme)).toBe("red");
    }
    for (const state of [
      "pending",
      "running",
      "waiting_review",
      "waiting_collaboration",
      "waiting_manual",
      "waiting_script",
      "cancelled",
    ]) {
      expect(workflowStageProgressColor(state, theme)).toBe("gray");
    }
  });
  it("chooses safe preview formats and accurately displays small file sizes", () => {
    expect(artifactViewKind("report.MD")).toBe("markdown");
    expect(artifactViewKind("proof.png")).toBe("image");
    expect(artifactViewKind("deck.pdf")).toBe("pdf");
    expect(artifactViewKind("config.json")).toBe("text");
    expect(artifactViewKind("image.svg")).toBe("unsupported");
    expect(artifactViewKind("report.pptx")).toBe("unsupported");
    expect(artifactViewKind("script.html")).toBe("text");
    expect(formatArtifactSize(1)).toBe("1 B");
    expect(formatArtifactSize(1024)).toBe("1 KB");
  });
});
