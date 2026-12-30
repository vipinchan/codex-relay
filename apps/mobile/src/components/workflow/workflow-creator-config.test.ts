import { expect, it } from "vitest";
import {
  normalizeWorkflowMaterials,
  workflowCreatorConfigReady,
  workflowCopyConfig,
} from "./workflow-creator-config";
const base = {
  workspacePath: "/project",
  name: "",
  description: "",
  materialPaths: ["doc/PRD.md"],
  classification: "internal" as const,
  authorization: true,
};
it("requires a selected workspace and explicit authorization for internal material", () => {
  expect(workflowCreatorConfigReady(base)).toBe(true);
  expect(workflowCreatorConfigReady({ ...base, workspacePath: "" })).toBe(false);
  expect(workflowCreatorConfigReady({ ...base, authorization: false })).toBe(false);
  expect(
    workflowCreatorConfigReady({ ...base, classification: "non_sensitive", authorization: false }),
  ).toBe(true);
});
it("uses the actual API schema and does not permit duplicate or traversing source paths", () => {
  expect(normalizeWorkflowMaterials(" doc/PRD.md\n\n spec.md ")).toEqual(["doc/PRD.md", "spec.md"]);
  expect(workflowCreatorConfigReady({ ...base, materialPaths: ["../outside"] })).toBe(false);
  expect(workflowCreatorConfigReady({ ...base, materialPaths: ["doc.md", "doc.md"] })).toBe(false);
  expect(workflowCreatorConfigReady({ ...base, name: "x".repeat(120) })).toBe(true);
  expect(workflowCreatorConfigReady({ ...base, name: "x".repeat(121) })).toBe(false);
});

it("copies configuration only and requires fresh authorization for internal material", () => {
  const source = {
    templateId: "template",
    templateVersion: 2,
    name: "Source",
    description: "Purpose",
    workspacePath: "/project",
    roleBindings: { producer: "bot" },
    materialRefs: [{ path: "docs/PRD.md", sha256: "old" }],
    dataClassification: "internal" as const,
    stages: [{ state: "accepted", attempt: { id: "old-attempt" } }],
    state: "completed",
    preflightDigest: "old",
  };
  const copied = workflowCopyConfig(source, " (copy)");
  expect(copied).toEqual({
    templateId: "template",
    templateVersion: 2,
    name: "Source (copy)",
    description: "Purpose",
    workspacePath: "/project",
    roleBindings: { producer: "bot" },
    materials: "docs/PRD.md",
    classification: "internal",
    authorization: false,
  });
  expect(
    workflowCreatorConfigReady({
      ...copied,
      materialPaths: normalizeWorkflowMaterials(copied.materials),
    }),
  ).toBe(false);
  copied.roleBindings.producer = "replacement";
  expect(source.roleBindings.producer).toBe("bot");
});
