import type { WorkflowLightStageDefinition } from "codex-relay/api-schema";

type ManifestOption = { sourceStageIndex: number; manifestPath: string; label: string };
type Fanout = NonNullable<WorkflowLightStageDefinition["fanout"]>;
export type WorkflowTaskMode = "single" | "shared" | "independent";

export function workflowManifestOptions(
  stages: { name: string; outputFiles?: string[]; fanout?: unknown }[],
  index: number,
): ManifestOption[] {
  return stages.slice(0, index).flatMap((stage, sourceStageIndex) =>
    stage.fanout
      ? []
      : (stage.outputFiles ?? [])
          .filter((p) => /\.json$/i.test(p))
          .map((manifestPath) => ({
            sourceStageIndex,
            manifestPath,
            label: `${sourceStageIndex + 1}. ${stage.name} / ${manifestPath}`,
          })),
  );
}

export function workflowTaskModeConfig(
  mode: WorkflowTaskMode,
  options: ManifestOption[],
  previous?: Fanout,
): Fanout | undefined {
  if (mode === "single") return undefined;
  const selected =
    options.find(
      (x) =>
        x.sourceStageIndex === previous?.sourceStageIndex &&
        x.manifestPath === previous?.manifestPath,
    ) ?? options[0];
  if (!selected) return undefined;
  return {
    sourceStageIndex: selected.sourceStageIndex,
    manifestPath: selected.manifestPath,
    sessionMode: mode,
    concurrencyLimit:
      mode === "shared"
        ? 1
        : previous?.sessionMode === "shared"
          ? 2
          : (previous?.concurrencyLimit ?? 2),
  };
}
