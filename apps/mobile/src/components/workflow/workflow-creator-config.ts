import { WorkflowPreflightRequestSchema } from "codex-relay/api-schema";
export function normalizeWorkflowMaterials(text: string) {
  return text
    .split("\n")
    .map((v) => v.trim())
    .filter(Boolean);
}
export function workflowCreatorConfigReady(input: {
  workspacePath: string;
  name: string;
  description: string;
  materialPaths: string[];
  classification: "non_sensitive" | "internal";
  authorization: boolean;
}) {
  const schema = WorkflowPreflightRequestSchema.shape;
  return (
    schema.workspacePath.safeParse(input.workspacePath).success &&
    (!input.name.trim() || schema.name.safeParse(input.name).success) &&
    schema.description.safeParse(input.description).success &&
    schema.materialPaths.safeParse(input.materialPaths).success &&
    new Set(input.materialPaths).size === input.materialPaths.length &&
    (input.classification !== "internal" || input.authorization)
  );
}

/** Configuration only: never copy state, approvals, old session IDs or authorization. */
export function workflowCopyConfig(
  run: {
    templateId: string;
    templateVersion: number;
    name: string;
    description?: string;
    workspacePath: string;
    roleBindings?: Record<string, string>;
    materialRefs?: { path: string }[];
    dataClassification?: "non_sensitive" | "internal";
  },
  suffix: string,
) {
  return {
    templateId: run.templateId,
    templateVersion: run.templateVersion,
    name: run.name.slice(0, Math.max(0, 120 - suffix.length)) + suffix,
    description: run.description ?? "",
    workspacePath: run.workspacePath,
    roleBindings: { ...run.roleBindings },
    materials: (run.materialRefs ?? []).map((m) => m.path).join("\n"),
    classification: run.dataClassification ?? "non_sensitive",
    authorization: false,
  };
}
