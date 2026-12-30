import { expect, it } from "vitest";
import { createApp } from "../src/app.js";

it("preserves exact approval and archive events, protects metadata by revision, and pages history", async () => {
  const app = createApp({
    appServer: {} as import("../src/app-server.js").CodexAppServerClient,
    workspacePath: "/tmp",
  });
  const req = (path: string, body: unknown, method = "POST") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const t = (
    await (
      await req("/v1/workflow/templates", {
        requestId: "t",
        name: "Manual",
        stages: [
          { name: "A", executorKind: "manual", instructions: "Produce", requireApproval: true },
        ],
      })
    ).json()
  ).template;
  expect(
    (await req("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: 1 })).status,
  ).toBe(200);
  const create = {
    templateId: t.id,
    templateVersion: 1,
    name: "Run",
    description: "First",
    workspacePath: "/tmp",
  };
  const p = await (await req("/v1/workflow/preflight", { ...create, kind: "pipeline" })).json();
  expect(
    (
      await req("/v1/workflow/runs", {
        ...create,
        description: "Changed",
        requestId: "r",
        preflightDigest: p.digest,
      })
    ).status,
  ).toBe(409);
  let r = (
    await (
      await req("/v1/workflow/runs", { ...create, requestId: "r", preflightDigest: p.digest })
    ).json()
  ).run;
  expect(r.description).toBe("First");
  const base = "/v1/workflow/runs/" + r.id;
  expect(
    (await req(base + "/archive", { expectedRevision: r.revision, archive: true })).status,
  ).toBe(409);
  const edit = { expectedRevision: r.revision, name: "Renamed", description: "Second" };
  const edited = await req(base + "/metadata", edit, "PATCH");
  expect(edited.status).toBe(200);
  expect((await req(base + "/metadata", edit, "PATCH")).status).toBe(409);
  r = (await edited.json()).run;
  expect(r).toMatchObject({ name: "Renamed", description: "Second" });
  r = (
    await (await req(base + "/actions", { expectedRevision: r.revision, action: "start" })).json()
  ).run;
  r = (
    await (
      await req(base + "/manual", {
        expectedRevision: r.revision,
        attemptId: r.stages[0].attempt.id,
        text: "Result",
      })
    ).json()
  ).run;
  const decision = {
    expectedRevision: r.revision,
    attemptId: r.stages[0].attempt.id,
    resultDigest: r.stages[0].attempt.resultDigest,
    decision: "approve",
    reason: "Verified",
  };
  const result = await req(base + "/decisions", decision);
  expect(result.status).toBe(200);
  r = (await result.json()).run;
  expect(r.state).toBe("completed");
  expect((await req(base + "/decisions", decision)).status).toBe(200);
  r = (await (await req(base + "/archive", { expectedRevision: r.revision, archive: true })).json())
    .run;
  expect(r.archivedAt).toEqual(expect.any(String));
  expect(
    (await req(base + "/metadata", { ...edit, expectedRevision: r.revision }, "PATCH")).status,
  ).toBe(409);
  const restored = await req(base + "/archive", { expectedRevision: r.revision, archive: false });
  expect(restored.status).toBe(200);
  r = (await restored.json()).run;
  expect(r.archivedAt).toBeNull();
  const initial = (await (await app.request(base + "/events")).json()).events;
  expect(initial.filter((e: any) => e.type === "human_decision")).toHaveLength(1);
  expect(initial.find((e: any) => e.type === "human_decision").detail).toMatchObject({
    decision: "approve",
    resultDigest: decision.resultDigest,
    reason: "Verified",
  });
  expect(initial.map((e: any) => e.type)).toEqual(
    expect.arrayContaining(["created", "archived", "restored", "metadata_updated"]),
  );
  for (let i = 0; i < 27; i++) {
    const resp = await req(
      base + "/metadata",
      { expectedRevision: r.revision, name: "Renamed " + i, description: "Second" },
      "PATCH",
    );
    expect(resp.status).toBe(200);
    r = (await resp.json()).run;
  }
  const page = await (await app.request(base + "/events")).json();
  expect(page.events).toHaveLength(50);
  expect(page.nextBefore).toBe(page.events.at(-1).id);
  const older = await (await app.request(base + "/events?before=" + page.nextBefore)).json();
  expect(older.events.every((e: any) => e.id < page.nextBefore)).toBe(true);
  expect(older.events.some((e: any) => e.type === "created")).toBe(true);
  expect((await app.request(base + "/events?before=abc")).status).toBe(400);
});
