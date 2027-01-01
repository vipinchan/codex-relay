import {
  BotSchema,
  applyWorkflowRoleBindings,
  workflowInputRefsValid,
  workflowOutputPathsDisjoint,
  type Bot,
  type WorkflowLightStageDefinition,
} from "../api-schema.js";
import { WorkflowLightConflict, scriptContractId, type Tx } from "./store-support.js";

export async function frozenBot(tx: Tx, id: string): Promise<Bot> {
  const b = await tx
    .prepare(
      `SELECT id,name,color,instructions,model,reasoning_effort AS reasoningEffort,service_tier AS serviceTier,runtime_mode AS runtimeMode,preferred_skills_json,preferred_plugins_json,created_at AS createdAt,updated_at AS updatedAt,deleted_at AS deletedAt,archived_at AS archivedAt FROM bots WHERE id=? AND deleted_at IS NULL AND archived_at IS NULL`,
    )
    .get(id);
  if (!b) throw new WorkflowLightConflict("BOT unavailable");
  return BotSchema.parse({
    ...b,
    model: b.model ?? undefined,
    reasoningEffort: b.reasoningEffort ?? undefined,
    serviceTier: b.serviceTier ?? undefined,
    preferredSkills: JSON.parse(String(b.preferred_skills_json)),
    preferredPlugins: JSON.parse(String(b.preferred_plugins_json)),
  });
}

export async function assertBots(
  tx: Tx,
  stages: {
    validatorId?: WorkflowLightStageDefinition["validatorId"];
    requireApproval?: boolean;
    fanout?: WorkflowLightStageDefinition["fanout"];
    outputFiles?: string[];
    inputRefs?: WorkflowLightStageDefinition["inputRefs"];
    botId?: string;
    reviewer?: { botId: string };
    executorKind?: "agent" | "manual" | "script";
    interactionMode?: "automatic" | "collaborative";
    script?: { command: string[]; timeoutMs: number; contractId?: string };
  }[],
) {
  if (!workflowInputRefsValid(stages))
    throw new WorkflowLightConflict(
      "Input references must select unique, declared artifacts from earlier stages.",
    );
  const ids: string[] = [];
  for (const [index, s] of stages.entries()) {
    if (!workflowOutputPathsDisjoint(s.outputFiles ?? []))
      throw new WorkflowLightConflict("Declared output files cannot duplicate or overlap.");
    if (
      s.fanout?.sessionMode === "shared" &&
      (s.fanout.concurrencyLimit !== 1 || !s.requireApproval)
    )
      throw new WorkflowLightConflict(
        "Shared task session requires serial execution and human approval.",
      );
    if (s.fanout && !/\.json$/i.test(s.fanout.manifestPath))
      throw new WorkflowLightConflict("Task manifest must be a JSON file.");
    if (s.fanout && (s.executorKind ?? "agent") !== "agent")
      throw new WorkflowLightConflict("Fan-out stage requires an Agent BOT.");
    if (
      s.fanout &&
      (s.fanout.sourceStageIndex >= index ||
        !stages[s.fanout.sourceStageIndex]?.outputFiles?.includes(s.fanout.manifestPath) ||
        stages[s.fanout.sourceStageIndex]?.fanout)
    )
      throw new WorkflowLightConflict(
        "Fan-out manifest must be a declared file of an earlier stage.",
      );
    if (s.validatorId === "nonempty-files-v1" && !s.fanout && !s.outputFiles?.length)
      throw new WorkflowLightConflict("Nonempty-files validator requires declared output files.");
    if (s.script?.contractId && s.script.contractId !== scriptContractId(s.script))
      throw new WorkflowLightConflict(
        "Script contract does not match the fixed command and timeout.",
      );
    const kind = s.executorKind ?? "agent";
    if (s.interactionMode === "collaborative" && (kind !== "agent" || s.fanout))
      throw new WorkflowLightConflict("Collaborative mode requires a single Agent stage.");
    if (kind === "agent") {
      if (!s.botId || s.script)
        throw new WorkflowLightConflict("Agent stage needs a BOT and no script.");
      ids.push(s.botId);
    } else if (s.botId || (kind === "manual" && s.script) || (kind === "script" && !s.script))
      throw new WorkflowLightConflict("Select executor-specific fields only.");
    if (s.reviewer) {
      if (s.reviewer.botId === s.botId)
        throw new WorkflowLightConflict("Reviewer must be a different BOT.");
      ids.push(s.reviewer.botId);
    }
  }
  for (const id of new Set(ids))
    if (
      !(await tx
        .prepare("SELECT id FROM bots WHERE id=? AND deleted_at IS NULL AND archived_at IS NULL")
        .get(id))
    )
      throw new WorkflowLightConflict("Selected BOT is unavailable or archived.");
}

export function resolveRoles(
  stages: WorkflowLightStageDefinition[],
  bindings: Record<string, string> = {},
) {
  try {
    return applyWorkflowRoleBindings(stages, bindings);
  } catch (error) {
    throw new WorkflowLightConflict(String(error));
  }
}
