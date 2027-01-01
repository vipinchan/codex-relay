import { createHash } from "node:crypto";
import { z } from "zod";
import { ArtifactRelativePathSchema, workflowOutputPathsDisjoint } from "./api-schema.js";

// Business orchestration only. No process, model, or sandbox implementation.
// A task will use the existing attempt/session runtime once this planner is integrated.
export const FanoutManifestSchema = z
  .object({
    tasks: z
      .array(
        z
          .object({
            key: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/),
            name: z.string().trim().min(1).max(120),
            instructions: z.string().trim().min(1).max(20000),
            outputFiles: z.array(ArtifactRelativePathSchema).max(30).optional(),
          })
          .strict()
          .refine(
            (t) => workflowOutputPathsDisjoint(t.outputFiles ?? []),
            "Declared output files cannot duplicate or overlap.",
          ),
      )
      .min(1)
      .max(100),
  })
  .strict()
  .refine(
    (x) => new Set(x.tasks.map((t) => t.key.toLowerCase())).size === x.tasks.length,
    "Task keys must be unique, including case",
  );
export type FanoutManifest = z.infer<typeof FanoutManifestSchema>;
export function parseFanoutManifest(text: string) {
  if (Buffer.byteLength(text) > 1024 * 1024) throw Error("Fan-out manifest exceeds 1 MiB.");
  return FanoutManifestSchema.parse(JSON.parse(text));
}

export type FanoutTaskState =
  | "pending"
  | "reserved"
  | "sent_unknown"
  | "acknowledged"
  | "running"
  | "reviewing"
  | "waiting_manual"
  | "waiting_script"
  | "waiting_collaboration"
  | "waiting_review"
  | "accepted"
  | "rejected"
  | "failed"
  | "blocked"
  | "cancel_requested"
  | "cancelled";
export type FanoutTaskSlot = { key: string; state: FanoutTaskState };
const activeStates = new Set<FanoutTaskState>([
  "reserved",
  "sent_unknown",
  "acknowledged",
  "running",
  "reviewing",
  "waiting_manual",
  "waiting_script",
  "cancel_requested",
  "blocked", // unresolved native receipt remains an outstanding slot
]);
const blockedStates = new Set<FanoutTaskState>([
  "blocked",
  "failed",
  "rejected",
  "sent_unknown",
  "cancelled",
]);
export function planFanout(
  slots: FanoutTaskSlot[],
  configuredLimit: number,
  control: "running" | "paused" | "cancel_requested" = "running",
  shared = false,
) {
  if (!Number.isInteger(configuredLimit) || configuredLimit < 1 || configuredLimit > 4)
    throw Error("Fan-out concurrency must be between 1 and 4.");
  if (
    !slots.length ||
    slots.length > 100 ||
    new Set(slots.map((s) => s.key.toLowerCase())).size !== slots.length
  )
    throw Error("Invalid fan-out task identities.");
  const active = slots.filter((s) => activeStates.has(s.state)).length;
  const blocked = slots.some((s) => blockedStates.has(s.state));
  const allAccepted = slots.every((s) => s.state === "accepted");
  // No new reservations in pause, cancellation, or unknown/failed delivery; only explicit targeted retry may requeue.
  const held = shared && slots.some((s) => s.state === "waiting_review" || s.state === "waiting_collaboration");
  const ready =
    control === "running" && !blocked && !allAccepted && !held
      ? slots
          .filter((s) => s.state === "pending")
          .slice(0, Math.max(0, configuredLimit - active))
          .map((s) => s.key)
      : [];
  const state =
    control === "cancel_requested"
      ? active
        ? "cancel_requested"
        : "cancelled"
      : control === "paused"
        ? active
          ? "pause_requested"
          : "paused"
        : allAccepted
          ? "accepted"
          : blocked
            ? "blocked"
            : shared && slots.some((s) => s.state === "waiting_collaboration")
              ? "waiting_collaboration"
            : active || ready.length
              ? "running"
              : slots.some((s) => s.state === "waiting_review")
                ? "waiting_review"
                : "pending";
  return {
    state,
    ready,
    active,
    accepted: slots.filter((s) => s.state === "accepted").length,
    canAdvance: allAccepted && control === "running",
  } as const;
}

// Build the immutable fan-in candidate from the approved task records only.
// Caller must first verify the bytes of each snapshot through existing artifact verification.
export function fanInCandidate(
  manifest: FanoutManifest,
  results: {
    key: string;
    state: FanoutTaskState;
    attemptId: string;
    resultDigest: string | null;
    artifacts: { path: string; size: number; sha256: string }[];
  }[],
) {
  if (
    results.length !== manifest.tasks.length ||
    new Set(results.map((r) => r.key)).size !== results.length
  )
    throw Error("Fan-in task set is incomplete or duplicated.");
  const ordered = manifest.tasks.map((task) => {
    const r = results.find((x) => x.key === task.key);
    if (
      !r ||
      r.state !== "accepted" ||
      !r.attemptId ||
      !r.resultDigest ||
      !/^[a-f0-9]{64}$/.test(r.resultDigest)
    )
      throw Error("Fan-in requires an accepted result for every task.");
    const paths = task.outputFiles ?? [];
    if (
      paths.length !== r.artifacts.length ||
      !paths.every((path, i) => path === r.artifacts[i]?.path) ||
      !r.artifacts.every(
        (a) => Number.isSafeInteger(a.size) && a.size >= 0 && /^[a-f0-9]{64}$/.test(a.sha256),
      )
    )
      throw Error("Fan-in artifact contract does not match the accepted task.");
    return {
      key: task.key,
      attemptId: r.attemptId,
      resultDigest: r.resultDigest,
      artifacts: r.artifacts.map(({ path, size, sha256 }) => ({ path, size, sha256 })),
    };
  });
  return {
    tasks: ordered,
    digest: createHash("sha256").update(JSON.stringify(ordered)).digest("hex"),
  };
}
