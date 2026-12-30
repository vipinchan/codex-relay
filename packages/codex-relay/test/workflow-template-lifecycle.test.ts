import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { CodexAppServerClient } from "../src/app-server.js";

it("deletes only never-published drafts, rejects stale requests, and leaves existing runs operable after archive", async () => {
  const app = createApp({ appServer: {} as CodexAppServerClient, workspacePath: "/tmp" });
  const post = (path: string, data: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const cfg = {
    name: "Draft",
    stages: [{ name: "A", executorKind: "manual", instructions: "A", requireApproval: true }],
  };
  const t = (await (await post("/v1/workflow/templates", { requestId: "t", ...cfg })).json())
    .template;
  const route = "/v1/workflow/templates/" + t.id;
  expect((await post(route + "/delete-draft", { expectedRevision: 2 })).status).toBe(409);
  expect((await post(route + "/delete-draft", { expectedRevision: 1 })).status).toBe(200);
  expect((await app.request(route)).status).toBe(404);
  expect((await post("/v1/workflow/templates", { requestId: "t", ...cfg })).status).toBe(409);
  const next = (await (await post("/v1/workflow/templates", { requestId: "t2", ...cfg })).json())
    .template;
  const base = "/v1/workflow/templates/" + next.id;
  expect((await post(base + "/publish", { expectedRevision: 1 })).status).toBe(200);
  expect((await post(base + "/delete-draft", { expectedRevision: 1 })).status).toBe(409);
  let run = (
    await (
      await post("/v1/workflow/runs", {
        requestId: "r",
        templateId: next.id,
        templateVersion: 1,
        name: "Run",
        workspacePath: "/tmp",
      })
    ).json()
  ).run;
  expect((await post(base + "/archive", { expectedRevision: 1 })).status).toBe(200);
  expect(
    (
      await post("/v1/workflow/runs", {
        requestId: "r2",
        templateId: next.id,
        templateVersion: 1,
        name: "New",
        workspacePath: "/tmp",
      })
    ).status,
  ).toBe(409);
  const runBase = "/v1/workflow/runs/" + run.id;
  const started = await post(runBase + "/actions", {
    expectedRevision: run.revision,
    action: "start",
  });
  expect(started.status).toBe(200);
  run = (await started.json()).run;
  expect(run.state).toBe("waiting_manual");
  const result = await post(runBase + "/manual", {
    expectedRevision: run.revision,
    attemptId: run.stages[0].attempt.id,
    text: "Existing result",
  });
  expect(result.status).toBe(200);
  run = (await result.json()).run;
  const reviewed = await post(runBase + "/decisions", {
    expectedRevision: run.revision,
    attemptId: run.stages[0].attempt.id,
    resultDigest: run.stages[0].attempt.resultDigest,
    decision: "approve",
  });
  expect((await reviewed.json()).run.state).toBe("completed");
  const references = await (await app.request(base + "/versions/1/instances")).json();
  expect(references).toMatchObject({
    kind: "pipeline",
    total: 1,
    instances: [{ id: run.id, state: "completed", archivedAt: null }],
  });
  expect((await app.request(base + "/versions/99/instances")).status).toBe(404);
  expect((await app.request(base + "/versions/invalid/instances")).status).toBe(400);
  const bot = (
    await (await post("/v1/bots", { name: "Role", instructions: "Role", color: "#123456" })).json()
  ).bot;
  const group = (
    await (
      await post("/v1/workflow/group-templates", {
        requestId: "g",
        name: "Group",
        botIds: [bot.id],
        defaultBotId: bot.id,
      })
    ).json()
  ).template;
  expect(
    (
      await post("/v1/workflow/group-templates/" + group.id + "/delete-draft", {
        expectedRevision: 1,
      })
    ).status,
  ).toBe(200);
  expect((await app.request("/v1/workflow/group-templates/" + group.id)).status).toBe(404);
});

it("preserves template descriptions in exact Pipeline and Group published versions, including legacy edits", async () => {
  const app = createApp({ appServer: {} as CodexAppServerClient, workspacePath: "/tmp" });
  const req = (path: string, data: unknown, method = "POST") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const bot = (
    await (
      await req("/v1/bots", { name: "Member", instructions: "Member", color: "#123456" })
    ).json()
  ).bot;
  for (const kind of ["pipeline", "group"] as const) {
    const collection =
      kind === "pipeline" ? "/v1/workflow/templates" : "/v1/workflow/group-templates";
    const config =
      kind === "pipeline"
        ? {
            stages: [
              { name: "A", executorKind: "manual", instructions: "A", requireApproval: true },
            ],
          }
        : { botIds: [bot.id], defaultBotId: bot.id };
    const t = (
      await (
        await req(collection, {
          requestId: "template-" + kind,
          name: "Template",
          ...config,
          description: "First description",
        })
      ).json()
    ).template;
    expect(t.description).toBe("First description");
    const base = collection + "/" + t.id;
    expect((await req(base + "/publish", { expectedRevision: 1 })).status).toBe(200);
    let updated = await req(
      base + "/draft",
      { expectedRevision: 1, name: "Template", ...config, description: "New description" },
      "PUT",
    );
    expect(updated.status).toBe(200);
    expect((await updated.json()).template.description).toBe("New description");
    updated = await req(
      base + "/draft",
      { expectedRevision: 2, name: "Legacy client", ...config },
      "PUT",
    );
    expect((await updated.json()).template.description).toBe("New description");
    expect((await req(base + "/publish", { expectedRevision: 3 })).status).toBe(200);
    const versions = (
      await (await app.request("/v1/workflow/templates/" + t.id + "/versions")).json()
    ).versions;
    expect(versions.map((v: any) => [v.version, v.description])).toEqual([
      [2, "New description"],
      [1, "First description"],
    ]);
    const preflight = await req("/v1/workflow/preflight", {
      kind,
      templateId: t.id,
      templateVersion: 1,
      name: "Run",
      workspacePath: "/tmp",
    });
    expect(preflight.status).toBe(200);
    expect((await preflight.json()).templateDescription).toBe("First description");
    const cleared = await req(
      base + "/draft",
      { expectedRevision: 3, name: "Legacy client", ...config, description: "" },
      "PUT",
    );
    expect((await cleared.json()).template.description).toBe("");
  }
});

it("returns one template reference per BOT, differentiating draft, historical published roles and archived templates", async () => {
  const app = createApp({ appServer: {} as CodexAppServerClient, workspacePath: "/tmp" });
  const req = (path: string, data: unknown, method = "POST") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const a = (
    await (await req("/v1/bots", { name: "First", instructions: "First", color: "#123456" })).json()
  ).bot;
  const b = (
    await (
      await req("/v1/bots", { name: "Second", instructions: "Second", color: "#123456" })
    ).json()
  ).bot;
  const stage = (botId: string) => ({
    name: "Plan",
    botId,
    instructions: "plan",
    requireApproval: true,
  });
  const template = (
    await (
      await req("/v1/workflow/templates", {
        requestId: "p",
        name: "Pipeline",
        stages: [stage(a.id)],
      })
    ).json()
  ).template;
  const path = "/v1/workflow/templates/" + template.id;
  expect((await req(path + "/publish", { expectedRevision: 1 })).status).toBe(200);
  expect(
    (
      await req(
        path + "/draft",
        { name: "Pipeline", expectedRevision: 1, stages: [stage(b.id)] },
        "PUT",
      )
    ).status,
  ).toBe(200);
  expect((await req(path + "/publish", { expectedRevision: 2 })).status).toBe(200);
  const group = (
    await (
      await req("/v1/workflow/group-templates", {
        requestId: "g",
        name: "Group",
        botIds: [a.id, b.id],
        defaultBotId: a.id,
      })
    ).json()
  ).template;
  expect(
    (await req("/v1/workflow/group-templates/" + group.id + "/archive", { expectedRevision: 1 }))
      .status,
  ).toBe(200);
  const refs = async (id: string) =>
    (await (await app.request("/v1/workflow/bots/" + id + "/template-references")).json())
      .templates;
  const ra = await refs(a.id);
  expect(ra).toHaveLength(2);
  expect(ra.find((x: any) => x.id === template.id)).toMatchObject({
    draftReference: false,
    publishedVersions: [1],
  });
  expect(ra.find((x: any) => x.id === group.id)).toMatchObject({
    draftReference: true,
    publishedVersions: [],
    archivedAt: expect.any(String),
  });
  const rb = await refs(b.id);
  expect(rb.find((x: any) => x.id === template.id)).toMatchObject({
    draftReference: true,
    publishedVersions: [2],
  });
  expect(await refs("00000000-0000-4000-8000-000000000001")).toEqual([]);
});
