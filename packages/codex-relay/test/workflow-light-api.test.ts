import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

describe("ordinary workflow template and run", () => {
  it("creates a draft, publishes an immutable stage plan, creates a run from the exact version, and prevents archive of referenced BOTs", async () => {
    const app = createApp({ appServer: null, workspacePath: "/tmp" });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const bot = (
      await (await post("/v1/bots", { name: "Worker", color: "#123456", instructions: "" })).json()
    ).bot;
    const stages = ["Plan", "Build", "Review"].map((name) => ({
      name,
      botId: bot.id,
      instructions: name,
      requireApproval: true,
    }));
    const created = await post("/v1/workflow/templates", {
      requestId: "template-1",
      name: "Three stages",
      stages,
    });
    expect(created.status).toBe(201);
    const template = (await created.json()).template;
    expect(template).toMatchObject({ name: "Three stages", revision: 1, publishedVersion: null });
    expect(
      (
        await post("/v1/workflow/runs", {
          requestId: "run-1",
          templateId: template.id,
          templateVersion: 1,
          name: "run",
          workspacePath: "/tmp",
        })
      ).status,
    ).toBeGreaterThanOrEqual(400);
    const publication = await post(`/v1/workflow/templates/${template.id}/publish`, {
      expectedRevision: 1,
    });
    expect(publication.status).toBe(200);
    const published = (await publication.json()).template;
    expect(published.publishedVersion).toBe(1);
    const runRes = await post("/v1/workflow/runs", {
      requestId: "run-1",
      templateId: template.id,
      templateVersion: 1,
      name: "run",
      workspacePath: "/tmp",
    });
    expect(runRes.status).toBe(201);
    const run = (await runRes.json()).run;
    expect(run).toMatchObject({
      templateVersion: 1,
      mode: "ordinary",
      state: "draft",
      stages: stages.map((stage) => ({ ...stage, state: "pending" })),
    });
    expect((await (await app.request(`/v1/workflow/runs/${run.id}`)).json()).run).toEqual(run);
    const capacity = await app.request(`/v1/workflow/runs/${run.id}/storage`);
    expect(capacity.status).toBe(200);
    expect((await capacity.json()).storage).toMatchObject({
      managed: { files: 0, indexedBytes: 0 },
      outputVersions: 0,
      historicalVersions: 0,
      captureMaxFiles: 30,
    });
    expect((await app.request("/v1/workflow/runs/missing/storage")).status).toBe(404);
    expect((await (await app.request(`/v1/workflow/runs/${run.id}`)).json()).run).toEqual(run);

    expect((await post(`/v1/bots/${bot.id}/archive`, {})).status).toBe(409);
    const repeated = await post("/v1/workflow/runs", {
      requestId: "run-1",
      templateId: template.id,
      templateVersion: 1,
      name: "run",
      workspacePath: "/tmp",
    });
    expect((await repeated.json()).run.id).toBe(run.id);
    expect(
      (
        await post("/v1/workflow/runs", {
          requestId: "run-1",
          templateId: template.id,
          templateVersion: 1,
          name: "different",
          workspacePath: "/tmp",
        })
      ).status,
    ).toBe(409);
    expect((await (await app.request("/v1/workflow/runs")).json()).runs).toHaveLength(1);
    const edit = async (rev: number) =>
      app.request(`/v1/workflow/templates/${template.id}/draft`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedRevision: rev,
          name: "Revised",
          stages: [{ ...stages[0], instructions: "New plan" }],
        }),
      });
    expect((await edit(1)).status).toBe(200);
    expect((await edit(1)).status).toBe(409);
    expect(
      (
        await (
          await post(`/v1/workflow/templates/${template.id}/publish`, { expectedRevision: 2 })
        ).json()
      ).template.publishedVersion,
    ).toBe(2);
    expect(
      (
        await (
          await post(`/v1/workflow/templates/${template.id}/publish`, { expectedRevision: 2 })
        ).json()
      ).template.publishedVersion,
    ).toBe(2);
    expect((await (await app.request(`/v1/workflow/runs/${run.id}`)).json()).run).toEqual(run);
    const versions = (
      await (await app.request(`/v1/workflow/templates/${template.id}/versions`)).json()
    ).versions;
    expect(versions.map((v: any) => [v.kind, v.version, v.name, v.stages.length])).toEqual([
      ["pipeline", 2, "Revised", 1],
      ["pipeline", 1, "Three stages", 3],
    ]);
    const older = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "old-version",
          templateId: template.id,
          templateVersion: 1,
          name: "Old",
          workspacePath: "/tmp",
        })
      ).json()
    ).run;
    expect(older.stages).toHaveLength(3);
    const v2 = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "run-2",
          templateId: template.id,
          templateVersion: 2,
          name: "revised",
          workspacePath: "/tmp",
        })
      ).json()
    ).run;
    expect(v2.stages).toMatchObject([{ instructions: "New plan", state: "pending" }]);

    const bad = await post("/v1/workflow/templates", {
      requestId: "bad-template",
      name: "Invalid",
      stages: [
        {
          name: "No role",
          botId: "00000000-0000-4000-8000-000000000001",
          instructions: "test",
          requireApproval: true,
        },
      ],
    });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(
      (await post(`/v1/workflow/templates/${template.id}/archive`, { expectedRevision: 2 })).status,
    ).toBe(200);
    for (const item of [run, v2, older]) {
      const cancelled = await post(`/v1/workflow/runs/${item.id}/actions`, {
        action: "cancel",
        expectedRevision: item.revision,
      });
      expect(cancelled.status).toBe(200);
      expect((await cancelled.json()).run.state).toBe("cancelled");
    }
    expect(
      (
        await post("/v1/workflow/runs", {
          requestId: "run-3",
          templateId: template.id,
          templateVersion: 2,
          name: "blocked",
          workspacePath: "/tmp",
        })
      ).status,
    ).toBe(409);
    expect((await post(`/v1/bots/${bot.id}/archive`, {})).status).toBe(200);
  });
});

it("rejects overlapping file paths and invalid draft changes without mutating the published template", async () => {
  const app = createApp({ appServer: null, workspacePath: "/tmp" });
  const request = (path: string, body: unknown, method = "POST") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const stage = {
    name: "Manual",
    executorKind: "manual",
    instructions: "Output two files",
    requireApproval: true,
    outputFiles: ["docs/report.md", "docs/notes.md"],
  };
  const make = async (requestId: string, stages: unknown[]) =>
    request("/v1/workflow/templates", { requestId, name: "Test", stages });

  for (const outputFiles of [
    ["report", "report/page.md"],
    ["report/page.md", "report"],
  ]) {
    expect((await make("overlap-" + outputFiles[0], [{ ...stage, outputFiles }])).status).toBe(409);
  }
  const created = await make("valid-contract", [stage]);
  expect(created.status).toBe(201);
  const template = (await created.json()).template;
  const path = "/v1/workflow/templates/" + template.id;
  expect((await request(path + "/publish", { expectedRevision: 1 })).status).toBe(200);
  const before = (await (await app.request(path)).json()).template;
  const invalidCases = [
    { ...stage, outputFiles: ["report.md", "report.md"] },
    { ...stage, outputFiles: ["../outside"] },
    { ...stage, outputFiles: ["docs", "docs/report.md"] },
    { ...stage, instructions: "   " },
    { ...stage, validatorId: "not-registered" },
    { ...stage, inputRefs: [{ sourceStageIndex: 0 }] },
    { ...stage, executorKind: "script" },
    { ...stage, executorKind: "script", script: { command: ["printf", "SAFE"], timeoutMs: 999 } },
    {
      ...stage,
      executorKind: "script",
      script: { command: ["printf", "SAFE"], timeoutMs: 1000, contractId: "0".repeat(64) },
    },
  ];
  const invalidStageLists = [
    ...invalidCases.map((invalid) => [invalid]),
    [
      stage,
      { ...stage, name: "Second", inputRefs: [{ sourceStageIndex: 0, path: "not-declared.md" }] },
    ],
    [
      stage,
      {
        ...stage,
        name: "Second",
        inputRefs: [{ sourceStageIndex: 0 }, { sourceStageIndex: 0, path: "docs/report.md" }],
      },
    ],
  ];
  for (const invalid of invalidStageLists) {
    const res = await request(
      path + "/draft",
      { expectedRevision: 1, name: "Invalid", stages: invalid },
      "PUT",
    );
    expect([400, 409], JSON.stringify(invalid)).toContain(res.status);
    expect((await (await app.request(path)).json()).template).toEqual(before);
  }
});
