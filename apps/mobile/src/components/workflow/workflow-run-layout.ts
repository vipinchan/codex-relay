export function currentWorkflowStage<T extends { id: string; state: string }>(
  stages: T[] | undefined,
  selectedId?: string
): T | undefined {
  return (
    stages?.find((s) => s.id === selectedId) ??
    stages?.find((s) => s.state !== "accepted") ??
    stages?.at(-1)
  );
}
type ArtifactOwner = { attempt?: { artifacts?: readonly unknown[] | null } | null };
export function stageArtifactCount(
  stage: ArtifactOwner & { tasks?: readonly ArtifactOwner[] | null }
): number {
  return (
    (stage.attempt?.artifacts?.length ?? 0) +
    (stage.tasks ?? []).reduce((sum, t) => sum + (t.attempt?.artifacts?.length ?? 0), 0)
  );
}
export function selectedWorkflowTask<T extends { id: string }>(
  tasks: readonly T[] | undefined,
  selectedId?: string
): T | undefined {
  return selectedId ? tasks?.find((t) => t.id === selectedId) : undefined;
}
