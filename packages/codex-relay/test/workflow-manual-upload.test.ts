import { expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { CodexAppServerClient } from "../src/app-server.js";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
it("accepts only the exact declared upload set, captures actual bytes and never overwrites project files", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-upload-"));
  try {
    await writeFile(join(root, "report.md"), "workspace original");
    const app = createApp({ appServer: {} as CodexAppServerClient, workspacePath: root });
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const tpl = (
      await (
        await post("/v1/workflow/templates", {
          requestId: "t",
          name: "Upload",
          stages: [
            {
              name: "Manual",
              executorKind: "manual",
              instructions: "Upload report",
              outputFiles: ["report.md"],
              requireApproval: true,
            },
          ],
        })
      ).json()
    ).template;
    expect(tpl.id).toBeDefined();
    await post("/v1/workflow/templates/" + tpl.id + "/publish", { expectedRevision: 1 });
    let run = (
      await (
        await post("/v1/workflow/runs", {
          requestId: "r",
          templateId: tpl.id,
          templateVersion: 1,
          name: "r",
          workspacePath: root,
        })
      ).json()
    ).run;
    const base = "/v1/workflow/runs/" + run.id;
    await post(base + "/actions", { action: "start", expectedRevision: run.revision });
    run = (await (await app.request(base)).json()).run;
    const payload = {
      expectedRevision: run.revision,
      attemptId: run.stages[0].attempt.id,
      text: "",
      uploads: [{ path: "not-declared.md", base64: Buffer.from("bad").toString("base64") }],
    };
    expect((await post(base + "/manual", payload)).status).toBe(409);
    const bytes = Buffer.from([0, 9, 10, 99, 255]);
    const result = await post(base + "/manual", {
      ...payload,
      uploads: [{ path: "report.md", base64: bytes.toString("base64") }],
    });
    expect(result.status).toBe(200);
    run = (await result.json()).run;
    expect(run.state).toBe("waiting_review");
    const a = run.stages[0].attempt.artifacts[0];
    expect(a).toMatchObject({
      path: "report.md",
      size: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
    expect(await readFile(a.snapshotPath)).toEqual(bytes);
    expect(await readFile(join(root, "report.md"), "utf8")).toBe("workspace original");
    expect(
      (
        await post(base + "/manual", {
          ...payload,
          uploads: [{ path: "report.md", base64: bytes.toString("base64") }],
        })
      ).status,
    ).toBe(409);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
