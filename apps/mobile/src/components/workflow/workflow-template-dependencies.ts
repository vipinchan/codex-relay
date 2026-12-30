import {
  ArtifactRelativePathSchema,
  workflowOutputPathsDisjoint,
  type WorkflowLightStageDefinition,
} from "codex-relay/api-schema";
type InputRef = NonNullable<WorkflowLightStageDefinition["inputRefs"]>[number];

// Track producer identity through an edit. A missing producer stays invalid until explicitly fixed.
export function remapWorkflowDependencies(
  stages: WorkflowLightStageDefinition[],
  order: number[],
): WorkflowLightStageDefinition[] {
  return order.map((oldIndex) => {
    const stage = stages[oldIndex]!;
    const remap = (source: number) => order.indexOf(source);
    return {
      ...stage,
      ...(stage.fanout
        ? {
            fanout: { ...stage.fanout, sourceStageIndex: remap(stage.fanout.sourceStageIndex) },
          }
        : {}),
      ...(stage.inputRefs
        ? {
            inputRefs: stage.inputRefs.map((r) => ({
              ...r,
              sourceStageIndex: remap(r.sourceStageIndex),
            })),
          }
        : {}),
    };
  });
}

export function toggleWorkflowInput(refs: InputRef[], ref: InputRef): InputRef[] {
  if (refs.some((r) => r.sourceStageIndex === ref.sourceStageIndex && r.path === ref.path))
    return refs.filter((r) => r.sourceStageIndex !== ref.sourceStageIndex || r.path !== ref.path);
  return [
    ...refs.filter((r) => r.sourceStageIndex !== ref.sourceStageIndex || (r.path && ref.path)),
    ref,
  ];
}

export function workflowOutputPathIssue(paths: string[] = []): "invalid" | "overlap" | null {
  const normalized = paths.map((path) => path.trim()).filter(Boolean);
  if (
    normalized.length > 30 ||
    normalized.some((path) => !ArtifactRelativePathSchema.safeParse(path).success)
  )
    return "invalid";
  return workflowOutputPathsDisjoint(normalized) ? null : "overlap";
}
