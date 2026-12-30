import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
it("requires the same published configuration and BOT snapshot when a preflight digest is supplied", async () => {
  const app = createApp({ appServer: null, workspacePath: "/tmp" });
  const req = (path: string, data: unknown, method = "POST") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const bot = (
    await (
      await req("/v1/bots", { name: "Worker", color: "#123456", instructions: "First" })
    ).json()
  ).bot;
  const t = (
    await (
      await req("/v1/workflow/templates", {
        requestId: "t",
        name: "Test",
        stages: [{ name: "Plan", botId: bot.id, instructions: "plan", requireApproval: true }],
      })
    ).json()
  ).template;
  await req("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: 1 });
  const input = {
    kind: "pipeline",
    templateId: t.id,
    templateVersion: 1,
    name: "Run",
    workspacePath: "/tmp",
  };
  const checked = await req("/v1/workflow/preflight", input);
  expect(checked.status).toBe(200);
  const first = await checked.json();
  expect(first.roles).toMatchObject([{ id: bot.id, name: "Worker" }]);
  expect(first.roles[0]).not.toHaveProperty("instructions");
  const definition = await (await app.request("/v1/bots/" + bot.id + "/definition")).json();
  expect(
    (
      await req(
        "/v1/bots/" + bot.id,
        { instructions: "Revised", expectedRevision: definition.revision },
        "PATCH",
      )
    ).status,
  ).toBe(200);
  const { kind, ...create } = input;
  expect(
    (await req("/v1/workflow/runs", { ...create, requestId: "r", preflightDigest: first.digest }))
      .status,
  ).toBe(409);
  const second = await (await req("/v1/workflow/preflight", input)).json();
  expect(second.digest).not.toBe(first.digest);
  const r = await req("/v1/workflow/runs", {
    ...create,
    requestId: "r",
    preflightDigest: second.digest,
  });
  expect(r.status).toBe(201);
  const run = (await r.json()).run;
  expect(run.state).toBe("draft");
  expect(run.stages[0].producerConfig).toMatchObject({ id: bot.id, name: "Worker" });
  expect(run.stages[0].producerConfig).not.toHaveProperty("instructions");
  const newDefinition = await (await app.request("/v1/bots/" + bot.id + "/definition")).json();
  expect(
    (
      await req(
        "/v1/bots/" + bot.id,
        { name: "Renamed later", expectedRevision: newDefinition.revision },
        "PATCH",
      )
    ).status,
  ).toBe(200);
  const frozen = (await (await app.request("/v1/workflow/runs/" + run.id)).json()).run;
  expect(frozen.stages[0].producerConfig.name).toBe("Worker");

  expect(
    (
      await (
        await req("/v1/workflow/runs", {
          ...create,
          requestId: "r",
          preflightDigest: second.digest,
        })
      ).json()
    ).run.id,
  ).toBe(run.id);
});
it("also binds Group preflight to its exact member configuration", async () => {
  const app = createApp({ appServer: null, workspacePath: "/tmp" });
  const req = (path: string, data: unknown, method = "POST") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const bot = (
    await (await req("/v1/bots", { name: "Member", color: "#123456", instructions: "" })).json()
  ).bot;
  const t = (
    await (
      await req("/v1/workflow/group-templates", {
        requestId: "t",
        name: "Team",
        botIds: [bot.id],
        defaultBotId: bot.id,
      })
    ).json()
  ).template;
  await req("/v1/workflow/group-templates/" + t.id + "/publish", { expectedRevision: 1 });
  const input = {
    kind: "group",
    templateId: t.id,
    templateVersion: 1,
    name: "Group",
    workspacePath: "/tmp",
  };
  const p = await (await req("/v1/workflow/preflight", input)).json();
  expect(p.roles).toMatchObject([{ name: "Member" }]);
  const { kind, ...create } = input;
  expect(
    (
      await req("/v1/workflow/group-instances", {
        ...create,
        name: "different",
        requestId: "g",
        preflightDigest: p.digest,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await req("/v1/workflow/group-instances", {
        ...create,
        requestId: "g",
        preflightDigest: p.digest,
      })
    ).status,
  ).toBe(201);
});

it("reuses a shared stable producer role slot, supports instance-only BOT mapping and enforces locked/independent roles", async () => {
  const app = createApp({ appServer: null, workspacePath: "/tmp" });
  const req = (path: string, data: unknown, method = "POST") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const bots = await Promise.all(
    ["A", "B", "Reviewer"].map(
      async (name) =>
        (await (await req("/v1/bots", { name, color: "#123456", instructions: "" })).json()).bot,
    ),
  );
  const [a, b, reviewer] = bots;
  const stages = ["First", "Second"].map((name) => ({
    name,
    botId: a.id,
    producerSlotId: "shared-producer",
    instructions: name,
    requireApproval: true,
    reviewer: { botId: reviewer.id, criteria: "review", slotId: "review-" + name, locked: true },
  }));
  expect(
    (
      await req("/v1/workflow/templates", {
        requestId: "bad",
        name: "Conflict",
        stages: [stages[0], { ...stages[1], botId: b.id }],
      })
    ).status,
  ).toBe(409);
  const t = (
    await (await req("/v1/workflow/templates", { requestId: "t", name: "Roles", stages })).json()
  ).template;
  await req("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: 1 });
  const base = {
    kind: "pipeline",
    templateId: t.id,
    templateVersion: 1,
    name: "Run",
    workspacePath: "/tmp",
  };
  expect(
    (await req("/v1/workflow/preflight", { ...base, roleBindings: { "review-First": a.id } }))
      .status,
  ).toBe(409);
  expect(
    (
      await req("/v1/workflow/preflight", {
        ...base,
        roleBindings: { "shared-producer": reviewer.id },
      })
    ).status,
  ).toBe(409);
  expect(
    (await req("/v1/workflow/preflight", { ...base, roleBindings: { unknown: b.id } })).status,
  ).toBe(409);
  const roleBindings = { "shared-producer": b.id };
  const p = await (await req("/v1/workflow/preflight", { ...base, roleBindings })).json();
  expect(p.slots).toHaveLength(3);
  expect(p.slots.find((s: any) => s.id === "shared-producer")).toMatchObject({
    defaultBotId: a.id,
    selectedBotId: b.id,
    locked: false,
  });
  const { kind, ...create } = base;
  expect(
    (await req("/v1/workflow/runs", { ...create, requestId: "r", preflightDigest: p.digest }))
      .status,
  ).toBe(409);
  const result = await req("/v1/workflow/runs", {
    ...create,
    requestId: "r",
    roleBindings,
    preflightDigest: p.digest,
  });
  expect(result.status).toBe(201);
  const run = (await result.json()).run;
  expect(run.stages.map((s: any) => s.botId)).toEqual([b.id, b.id]);
  expect(run.stages.map((s: any) => s.reviewer.botId)).toEqual([reviewer.id, reviewer.id]);
  expect(
    (await (await app.request("/v1/workflow/templates/" + t.id)).json()).template.stages.map(
      (s: any) => s.botId,
    ),
  ).toEqual([a.id, a.id]);
});
