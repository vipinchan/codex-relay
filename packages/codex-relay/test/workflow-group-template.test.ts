import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
it("reuses canonical Group conversations with immutable template versions and idempotent creation", async () => {
  const app = createApp({ appServer: null, workspacePath: "/tmp" });
  const req = (path: string, body: unknown, method = "POST") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const a = (
    await (await req("/v1/bots", { name: "A", color: "#123456", instructions: "" })).json()
  ).bot;
  const b = (
    await (await req("/v1/bots", { name: "B", color: "#123456", instructions: "" })).json()
  ).bot;
  const base = {
    requestId: "group-template",
    name: "Group Template",
    botIds: [a.id, b.id],
    defaultBotId: a.id,
  };
  expect(
    (
      await req("/v1/workflow/group-templates", {
        ...base,
        defaultBotId: "00000000-0000-4000-8000-000000000001",
      })
    ).status,
  ).toBe(400);
  const created = await req("/v1/workflow/group-templates", base);
  expect(created.status).toBe(201);
  const t = (await created.json()).template;
  const run = {
    requestId: "group-1",
    templateId: t.id,
    templateVersion: 1,
    name: "Group Run",
    workspacePath: "/tmp",
  };
  expect((await req("/v1/workflow/group-instances", run)).status).toBe(409);
  expect(
    (await req("/v1/workflow/group-templates/" + t.id + "/publish", { expectedRevision: 1 }))
      .status,
  ).toBe(200);
  const r = await req("/v1/workflow/group-instances", run);
  expect(r.status).toBe(201);
  const first = (await r.json()).conversation;
  expect(first).toMatchObject({
    kind: "group",
    botIds: [a.id, b.id],
    defaultBotId: a.id,
    groupTemplate: { templateId: t.id, templateVersion: 1 },
  });
  const moved = await req("/v1/bot-conversations/" + first.id, { workspacePath: "/" }, "PATCH");
  expect(moved.status).toBe(409);
  expect(await moved.json()).toMatchObject({ error: { code: "workflow_conflict" } });
  expect(
    (await (await app.request("/v1/bot-conversations/" + first.id)).json()).conversation
      .workspacePath,
  ).toBe(first.workspacePath);
  expect((await (await req("/v1/workflow/group-instances", run)).json()).conversation.id).toBe(
    first.id,
  );
  expect((await req("/v1/workflow/group-instances", { ...run, name: "conflict" })).status).toBe(
    409,
  );
  expect(
    (
      await req(
        "/v1/workflow/group-templates/" + t.id + "/draft",
        { name: "Revised", botIds: [b.id], defaultBotId: b.id, expectedRevision: 1 },
        "PUT",
      )
    ).status,
  ).toBe(200);
  expect(
    (await req("/v1/workflow/group-templates/" + t.id + "/publish", { expectedRevision: 2 }))
      .status,
  ).toBe(200);
  const versions = (
    await (await app.request("/v1/workflow/templates/" + t.id + "/versions")).json()
  ).versions;
  expect(versions.map((v: any) => [v.kind, v.version, v.name, v.config.botIds])).toEqual([
    ["group", 2, "Revised", [b.id]],
    ["group", 1, "Group Template", [a.id, b.id]],
  ]);
  const second = (
    await (
      await req("/v1/workflow/group-instances", {
        ...run,
        requestId: "group-2",
        templateVersion: 2,
      })
    ).json()
  ).conversation;
  for (const [v, expected] of [
    [1, first.id],
    [2, second.id],
  ] as const) {
    const refs = await (
      await app.request("/v1/workflow/templates/" + t.id + "/versions/" + v + "/instances")
    ).json();
    expect(refs).toMatchObject({ kind: "group", total: 1, instances: [{ id: expected }] });
    expect(refs.instances[0]).not.toHaveProperty("state");
  }
  expect(second.id).not.toBe(first.id);
  expect(second.botIds).toEqual([b.id]);
  expect(
    (await (await app.request("/v1/bot-conversations/" + first.id)).json()).conversation,
  ).toEqual(first);
  expect((await (await app.request("/v1/bot-conversations")).json()).conversations).toHaveLength(2);
  expect((await (await app.request("/v1/workflow/templates")).json()).templates).toHaveLength(0);
  expect(
    (await req("/v1/workflow/group-templates/" + t.id + "/archive", { expectedRevision: 2 }))
      .status,
  ).toBe(200);
  expect((await req("/v1/workflow/group-instances", { ...run, requestId: "group-3" })).status).toBe(
    409,
  );
  expect(
    (await (await app.request("/v1/bot-conversations/" + first.id)).json()).conversation.id,
  ).toBe(first.id);
});
