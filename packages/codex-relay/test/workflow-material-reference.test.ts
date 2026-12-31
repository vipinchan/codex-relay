import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { CodexAppServerClient } from "../src/app-server.js";
import { mkdtemp, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

it("binds explicitly authorized material references to the reviewed bytes and refuses changes before native work", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-material-"));
  try {
    await writeFile(join(root, "source.md"), "verified");
    await symlink(join(root, "source.md"), join(root, "link.md"));
    const app = createApp({ appServer: {} as CodexAppServerClient, workspacePath: root });
    const post = (path: string, data: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      });
    const t = (
      await (
        await post("/v1/workflow/templates", {
          requestId: "t",
          name: "Materials",
          stages: [
            {
              name: "Manual",
              executorKind: "manual",
              instructions: "Read source",
              requireApproval: true,
            },
          ],
        })
      ).json()
    ).template;
    expect(
      (await post("/v1/workflow/templates/" + t.id + "/publish", { expectedRevision: 1 })).status,
    ).toBe(200);
    const create = {
      templateId: t.id,
      templateVersion: 1,
      name: "Materials run",
      workspacePath: root,
      materialPaths: ["source.md"],
      dataClassification: "internal",
      materialAuthorization: true,
    };
    const p = { ...create, kind: "pipeline" };
    expect(
      (await post("/v1/workflow/preflight", { ...p, materialAuthorization: false })).status,
    ).toBe(409);
    expect(
      (await post("/v1/workflow/preflight", { ...p, materialPaths: ["link.md"] })).status,
    ).toBe(409);
    expect(
      (await post("/v1/workflow/preflight", { ...p, materialPaths: ["../source.md"] })).status,
    ).toBe(400);
    const checked = await post("/v1/workflow/preflight", p);
    expect(checked.status).toBe(200);
    const first = await checked.json();
    expect(first.materialRefs).toEqual([
      { path: "source.md", size: 8, sha256: createHash("sha256").update("verified").digest("hex") },
    ]);
    expect(first.materialRefs[0]).not.toHaveProperty("snapshotPath");
    await writeFile(join(root, "source.md"), "changed");
    expect(
      (
        await post("/v1/workflow/runs", {
          ...create,
          requestId: "r",
          preflightDigest: first.digest,
        })
      ).status,
    ).toBe(409);
    expect((await post("/v1/workflow/runs", { ...create, requestId: "r" })).status).toBe(409);
    const second = await (await post("/v1/workflow/preflight", p)).json();
    const response = await post("/v1/workflow/runs", {
      ...create,
      requestId: "r",
      preflightDigest: second.digest,
    });
    expect(response.status).toBe(201);
    let r = (await response.json()).run;
    expect(r.materialRefs).toEqual(second.materialRefs);
    expect(r.dataClassification).toBe("internal");
    const base = "/v1/workflow/runs/" + r.id;
    const material = await app.request(base + "/materials/0");
    expect(material.status).toBe(200);
    expect((await material.json()).preview).toBe("changed");
    expect((await app.request(base + "/materials/1")).status).toBe(404);
    expect((await app.request(base + "/materials/-1")).status).toBe(404);
    await writeFile(join(root, "source.md"), "other");
    expect((await app.request(base + "/materials/0")).status).toBe(409);
    expect(
      (await post(base + "/actions", { expectedRevision: r.revision, action: "start" })).status,
    ).toBe(409);
    r = (await (await app.request(base)).json()).run;
    expect(r.state).toBe("draft");
    expect(r.stages[0].attempt).toBeNull();
    await writeFile(join(root, "source.md"), "changed");
    r = (
      await (
        await post(base + "/actions", { expectedRevision: r.revision, action: "start" })
      ).json()
    ).run;
    expect(r.state).toBe("waiting_manual");
    await writeFile(join(root, "source.md"), "other");
    expect(
      (
        await post(base + "/manual", {
          expectedRevision: r.revision,
          attemptId: r.stages[0].attempt.id,
          text: "Result",
        })
      ).status,
    ).toBe(409);
    await writeFile(join(root, "source.md"), "changed");
    const candidate = await post(base + "/manual", {
      expectedRevision: r.revision,
      attemptId: r.stages[0].attempt.id,
      text: "Result",
    });
    expect(candidate.status).toBe(200);
    r = (await candidate.json()).run;
    await writeFile(join(root, "source.md"), "other");
    expect(
      (
        await post(base + "/decisions", {
          expectedRevision: r.revision,
          attemptId: r.stages[0].attempt.id,
          resultDigest: r.stages[0].attempt.resultDigest,
          decision: "approve",
        })
      ).status,
    ).toBe(409);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
