import { expect, it } from "vitest";
import { createBotStore } from "../src/bot-store.js";
import { WorkflowLightStageDefinitionSchema } from "../src/api-schema.js";

it("blocks invalid machine candidates, preserves digest evidence, and retries with a new candidate before human approval", async () => {
  const store = await createBotStore(":memory:"),
    w = store.workflow;
  const t = await w.createTemplate({
    requestId: "t",
    name: "JSON review",
    stages: [
      {
        name: "Manual",
        executorKind: "manual",
        instructions: "Return JSON object",
        validatorId: "json-object-v1",
        requireApproval: true,
      },
    ],
  });
  await w.publishTemplate(t.id, t.revision);
  let run = await w.createRun({
    requestId: "r",
    templateId: t.id,
    templateVersion: 1,
    name: "r",
    workspacePath: "/tmp",
  });
  await w.startRun(run.id, run.revision);
  run = (await w.getRun(run.id))!;
  let a = run.stages[0]!.attempt!;
  await w.completeManual(run.id, run.revision, a.id, "not JSON", []);
  run = (await w.getRun(run.id))!;
  a = run.stages[0]!.attempt!;
  expect(run.state).toBe("blocked");
  expect(a.machineEvidence).toMatchObject({
    validatorId: "json-object-v1",
    decision: "fail",
    targetDigest: a.resultDigest,
  });
  await expect(
    w.decide(run.id, {
      expectedRevision: run.revision,
      attemptId: a.id,
      resultDigest: a.resultDigest!,
      decision: "approve",
    }),
  ).rejects.toThrow();
  await w.retryStage(run.id, run.revision);
  run = (await w.getRun(run.id))!;
  const b = run.stages[0]!.attempt!;
  expect(b.id).not.toBe(a.id);
  await w.completeManual(run.id, run.revision, b.id, '{"pass":true}', []);
  run = (await w.getRun(run.id))!;
  const c = run.stages[0]!.attempt!;
  expect(run.state).toBe("waiting_review");
  expect(c.machineEvidence).toMatchObject({ decision: "pass", targetDigest: c.resultDigest });
  expect(
    (await w.listAttempts(run.stages[0]!.id))?.map((x) => x.machineEvidence?.decision),
  ).toEqual(["fail", "pass"]);
  await w.decide(run.id, {
    expectedRevision: run.revision,
    attemptId: c.id,
    resultDigest: c.resultDigest!,
    decision: "approve",
  });
  expect((await w.getRun(run.id))?.state).toBe("completed");
});
it("fails closed on unknown registered validator IDs and on missing declared files", async () => {
  expect(
    WorkflowLightStageDefinitionSchema.safeParse({
      name: "Unknown",
      executorKind: "manual",
      instructions: "test",
      validatorId: "unregistered",
    }).success,
  ).toBe(false);
  const store = await createBotStore(":memory:"),
    w = store.workflow;
  await expect(
    w.createTemplate({
      requestId: "t",
      name: "Files",
      stages: [
        {
          name: "Manual",
          executorKind: "manual",
          instructions: "Provide file",
          validatorId: "nonempty-files-v1",
          requireApproval: true,
        },
      ],
    }),
  ).rejects.toThrow("declared output files");
});

it("keeps an empty declared file as failed evidence and only advances after nonempty bytes are captured", async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { captureWorkflowArtifacts } = await import("../src/workflow-light-artifacts.js");
  const root = await mkdtemp(join(tmpdir(), "relay-machine-"));
  try {
    const store = await createBotStore(":memory:"),
      w = store.workflow;
    const t = await w.createTemplate({
      requestId: "t",
      name: "Files",
      stages: [
        {
          name: "Manual",
          executorKind: "manual",
          instructions: "Provide report",
          validatorId: "nonempty-files-v1",
          outputFiles: ["report.md"],
          requireApproval: false,
        },
      ],
    });
    await w.publishTemplate(t.id, t.revision);
    let run = await w.createRun({
      requestId: "r",
      templateId: t.id,
      templateVersion: 1,
      name: "r",
      workspacePath: root,
    });
    await w.startRun(run.id, run.revision);
    run = (await w.getRun(run.id))!;
    await writeFile(join(root, "report.md"), "");
    const d1 = join(root, "first");
    await mkdir(d1);
    await w.completeManual(
      run.id,
      run.revision,
      run.stages[0]!.attempt!.id,
      "",
      await captureWorkflowArtifacts(root, d1, ["report.md"]),
    );
    run = (await w.getRun(run.id))!;
    expect(run.state).toBe("blocked");
    expect(run.stages[0]!.attempt!.machineEvidence?.decision).toBe("fail");
    await w.retryStage(run.id, run.revision);
    run = (await w.getRun(run.id))!;
    await writeFile(join(root, "report.md"), "real bytes");
    const d2 = join(root, "second");
    await mkdir(d2);
    await w.completeManual(
      run.id,
      run.revision,
      run.stages[0]!.attempt!.id,
      "",
      await captureWorkflowArtifacts(root, d2, ["report.md"]),
    );
    run = (await w.getRun(run.id))!;
    expect(run.state).toBe("completed");
    expect(run.stages[0]!.attempt!.machineEvidence).toMatchObject({
      decision: "pass",
      targetDigest: run.stages[0]!.attempt!.resultDigest,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
