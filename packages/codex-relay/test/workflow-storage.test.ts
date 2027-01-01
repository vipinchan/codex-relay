import { expect, it, vi } from "vitest";
import { connect } from "../src/libsql-database.js";
import { initializeWorkflowStore } from "../src/workflow/store-migrations.js";
import { createStorageStore, summarizeWorkflowStorage } from "../src/workflow/store-storage.js";
import { requireWorkflowCapacity } from "../src/workflow/storage-capacity.js";
import { statfs } from "node:fs/promises";

vi.mock("node:fs/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:fs/promises")>()),
  statfs: vi.fn(async () => ({ bavail: 100n, bsize: 4096n })),
}));
const file = (name: string, size: number) => ({
  path: name + ".png",
  size,
  sha256: "a".repeat(64),
  snapshotPath: "/fixture/" + name,
});
it("counts shared aggregate references once, archives old versions without erasing previously approved files", () => {
  const old = file("old", 20),
    shared = file("shared", 30),
    supplement = file("supplement", 5);
  const summary = summarizeWorkflowStorage({
    inputs: [file("source", 10)],
    versions: [
      {
        attemptId: "a1",
        stageId: "stage",
        current: false,
        accepted: true,
        artifacts: [old, shared],
      },
      { attemptId: "a2", stageId: "stage", current: true, accepted: true, artifacts: [shared] },
      {
        attemptId: "a3",
        stageId: "stage",
        current: true,
        accepted: false,
        artifacts: [file("new", 40)],
      },
    ],
    supplemental: [supplement, supplement],
    availableBytes: 1000,
  });
  expect(summary).toMatchObject({
    inputs: { files: 1, indexedBytes: 10 },
    outputs: { files: 3, indexedBytes: 90 },
    historicalOutputs: { files: 1, indexedBytes: 20 },
    acceptedOutputs: { files: 2, indexedBytes: 50 },
    supplemental: { files: 1, indexedBytes: 5 },
    managed: { files: 4, indexedBytes: 95 },
    outputVersions: 3,
    historicalVersions: 1,
    stageVersions: [{ stageId: "stage", total: 3, historical: 1, historicalAttemptIds: ["a1"] }],
  });
});
it("queries the actual indexed workflow versions and preserves history when workspace capacity cannot be checked", async () => {
  const db = connect(":memory:");
  await initializeWorkflowStore(db);
  await db
    .prepare(
      "INSERT INTO workflow_light_runs(id,request_id,request_digest,template_id,template_version,name,workspace_path,state,revision,material_refs_json,workspace_identity) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    )
    .run(
      "r",
      "req",
      "hash",
      "t",
      1,
      "R",
      "/not-real-workspace",
      "completed",
      5,
      JSON.stringify([file("source", 10)]),
      "wrong-identity",
    );
  await db
    .prepare(
      "INSERT INTO workflow_light_stages(id,run_id,position,definition_json,state,current_attempt_id) VALUES(?,?,?,?,?,?)",
    )
    .run("s", "r", 0, "{}", "accepted", "a2");
  for (const [id, ordinal, f, superseded] of [
    ["a1", 1, file("old", 20), "old"],
    ["a2", 2, file("new", 40), null],
  ] as const) {
    await db
      .prepare(
        "INSERT INTO workflow_light_attempts(id,stage_id,ordinal,phase,decision,artifacts_json,superseded_at) VALUES(?,?,?,?,?,?,?)",
      )
      .run(id, "s", ordinal, "terminal", "approve", JSON.stringify([f]), superseded);
  }
  await db
    .prepare(
      "INSERT INTO workflow_light_events(run_id,revision,type,stage_id,attempt_id,detail_json,created_at) VALUES(?,?,?,?,?,?,?)",
    )
    .run(
      "r",
      4,
      "collaboration_material",
      "s",
      "a1",
      JSON.stringify({ artifacts: [file("extra", 7)] }),
      "2027-01-01",
    );
  const store = createStorageStore(db);
  const x = await store.getStorageSummary("r");
  expect(x).toMatchObject({
    outputs: { files: 2, indexedBytes: 60 },
    historicalVersions: 1,
    stageVersions: [{ stageId: "s", total: 2, historical: 1, historicalAttemptIds: ["a1"] }],
    historicalOutputs: { files: 1, indexedBytes: 20 },
    acceptedOutputs: { files: 2, indexedBytes: 60 },
    supplemental: { files: 1, indexedBytes: 7 },
    managed: { files: 3, indexedBytes: 67 },
    availableBytes: null,
  });
  expect(await store.getStorageSummary("missing")).toBeUndefined();
  expect((await db.prepare("SELECT COUNT(*) AS n FROM workflow_light_attempts").get())?.n).toBe(2);
});
it("refuses writes exceeding available bytes, without clearing history or rejecting unavailable capacity probes", async () => {
  await expect(requireWorkflowCapacity("/fixture", 409600)).resolves.toBeUndefined();
  await expect(requireWorkflowCapacity("/fixture", 409601)).rejects.toThrow(
    "Insufficient workspace disk space",
  );
  vi.mocked(statfs).mockRejectedValueOnce(new Error("unavailable"));
  await expect(requireWorkflowCapacity("/fixture", 999999)).resolves.toBeUndefined();
});
