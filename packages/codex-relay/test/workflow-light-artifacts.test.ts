import { expect, it } from "vitest";
import { mkdtemp, writeFile, readFile, mkdir, rm, symlink, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  captureWorkflowArtifacts,
  verifyWorkflowArtifacts,
} from "../src/workflow-light-artifacts.js";
it("snapshots only declared real files without permitting traversal or accepting later changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-artifacts-"));
  try {
    const source = join(root, "stage"),
      dest = join(root, "snapshots");
    await mkdir(source);
    await mkdir(dest);
    await writeFile(join(source, "report.txt"), "Actual report");
    const artifacts = await captureWorkflowArtifacts(source, dest, ["report.txt"]);
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]).toMatchObject({ path: "report.txt", size: 13 });
    await writeFile(join(source, "report.txt"), "changed source");
    expect(await readFile(artifacts[0]!.snapshotPath, "utf8")).toBe("Actual report");
    await expect(verifyWorkflowArtifacts(artifacts)).resolves.toBeUndefined();
    await chmod(artifacts[0]!.snapshotPath, 0o600);
    await writeFile(artifacts[0]!.snapshotPath, "tampered");
    await expect(verifyWorkflowArtifacts(artifacts)).rejects.toThrow();
    await expect(captureWorkflowArtifacts(source, dest, ["../outside"])).rejects.toThrow();
    await symlink(join(source, "report.txt"), join(source, "alias.txt"));
    await expect(captureWorkflowArtifacts(source, dest, ["alias.txt"])).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.each([false, true])(
  "binds file manifests to review and hands approved snapshots to next stage (explicit input selection = %s)",
  async (explicit) => {
    const { createApp } = await import("../src/app.js");
    const root = await mkdtemp(join(tmpdir(), "relay-file-pipeline-"));
    let calls: string[] = [];
    let count = 0;
    try {
      const turns = new Map();
      const appServer = {
        async listModels() {
          return [
            {
              id: "fixture",
              model: "fixture",
              displayName: "Fixture",
              isDefault: true,
              defaultReasoningEffort: "medium",
            },
          ];
        },
        async startThread() {
          return { id: "thread-" + (count + 1) };
        },
        async resumeThread() {
          return {};
        },
        async startTurn(input: { threadId: string; cwd: string; input: unknown }) {
          count++;
          calls.push(JSON.stringify(input.input));
          if (count === 1) {
            await writeFile(join(input.cwd, "report.md"), "Verified file content");
            await writeFile(join(input.cwd, "notes.md"), "Unselected notes");
          }
          const t = {
            id: "turn-" + count,
            status: { type: "completed" },
            items: [{ id: "reply-" + count, type: "agentMessage", text: "Result " + count }],
          };
          turns.set(input.threadId, t);
          return t;
        },
        async readThread(id: string) {
          return { turns: [turns.get(id)] };
        },
      } as unknown as import("../src/app-server.js").CodexAppServerClient;
      const app = createApp({ appServer, workspacePath: root });
      const post = (path: string, body: unknown) =>
        app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const bot = (
        await (
          await post("/v1/bots", { name: "Worker", color: "#123456", instructions: "" })
        ).json()
      ).bot;
      const template = (
        await (
          await post("/v1/workflow/templates", {
            requestId: "t",
            name: "Files",
            stages: [
              {
                name: "Produce",
                botId: bot.id,
                instructions: "Write report",
                outputFiles: ["report.md", "notes.md"],
                requireApproval: true,
              },
              {
                name: "Review",
                botId: bot.id,
                instructions: "Read accepted report",
                ...(explicit ? { inputRefs: [{ sourceStageIndex: 0, path: "report.md" }] } : {}),
                requireApproval: true,
              },
            ],
          })
        ).json()
      ).template;
      expect(template).toBeDefined();
      if (explicit) {
        for (const inputRefs of [
          [{ sourceStageIndex: 1 }],
          [{ sourceStageIndex: 0, path: "not-declared.md" }],
          [{ sourceStageIndex: 0 }, { sourceStageIndex: 0, path: "report.md" }],
        ]) {
          expect(
            (
              await post("/v1/workflow/templates", {
                requestId: JSON.stringify(inputRefs),
                name: "Invalid input",
                stages: [
                  {
                    name: "First",
                    botId: bot.id,
                    instructions: "first",
                    outputFiles: ["report.md"],
                  },
                  { name: "Second", botId: bot.id, instructions: "second", inputRefs },
                ],
              })
            ).status,
          ).toBeGreaterThanOrEqual(400);
        }
      }
      await post("/v1/workflow/templates/" + template.id + "/publish", { expectedRevision: 1 });
      let run = (
        await (
          await post("/v1/workflow/runs", {
            requestId: "r",
            templateId: template.id,
            templateVersion: 1,
            name: "R",
            workspacePath: root,
          })
        ).json()
      ).run;
      const path = "/v1/workflow/runs/" + run.id;
      const wait = async (position: number) => {
        for (let i = 0; i < 100; i++) {
          run = (await (await app.request(path)).json()).run;
          if (run.stages[position].state === "waiting_review") return;
          await new Promise((r) => setTimeout(r, 15));
        }
        throw Error(JSON.stringify(run));
      };
      await post(path + "/actions", { action: "start", expectedRevision: run.revision });
      await wait(0);
      const a = run.stages[0].attempt,
        artifact = a.artifacts[0];
      expect(artifact.path).toBe("report.md");
      expect(
        (await (await app.request("/v1/workflow/attempts/" + a.id + "/artifacts/0")).json())
          .preview,
      ).toBe("Verified file content");
      const decision = {
        expectedRevision: run.revision,
        attemptId: a.id,
        resultDigest: a.resultDigest,
        decision: "approve",
      };
      await chmod(artifact.snapshotPath, 0o600);
      await writeFile(artifact.snapshotPath, "tampered");
      expect((await post(path + "/decisions", decision)).status).toBe(409);
      expect(count).toBe(1);
      await writeFile(artifact.snapshotPath, "Verified file content");
      await chmod(artifact.snapshotPath, 0o400);
      expect((await post(path + "/decisions", decision)).status).toBe(200);
      await wait(1);
      expect(calls[1]).toContain(artifact.snapshotPath);
      expect(calls[1]).toContain(artifact.sha256);
      const notes = a.artifacts.find((x: { path: string }) => x.path === "notes.md");
      expect(notes).toBeDefined();
      if (explicit) {
        expect(calls[1]).not.toContain(notes.snapshotPath);
        expect(calls[1]).not.toContain(notes.sha256);
        expect(calls[1]).not.toContain("Result 1");
      } else {
        expect(calls[1]).toContain(notes.snapshotPath);
        expect(calls[1]).toContain("Result 1");
      }
      expect(count).toBe(2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
