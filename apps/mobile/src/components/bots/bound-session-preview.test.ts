import { describe, expect, it } from "vitest";
import { resolveBoundWorkspace, readOnlyPreviewTabs } from "./bound-session-preview";
describe("bound session workspace preview", () => {
  const group = { id: "group", kind: "group", workspacePath: "/project" } as const;
  const bindings = [
    {
      conversationId: "group",
      kind: "group",
      botId: "a",
      threadId: "thread-a",
      workspacePath: "/project/a",
    },
    {
      conversationId: "group",
      kind: "group",
      botId: "b",
      threadId: "thread-b",
      workspacePath: "/project/b",
    },
  ];
  it("uses only the matching native member workspace and never falls back to the Group root", () => {
    expect(resolveBoundWorkspace(group, bindings, "a", "thread-a")).toBe("/project/a");
    expect(resolveBoundWorkspace(group, bindings, "a", "thread-b")).toBeUndefined();
    expect(resolveBoundWorkspace(group, [], "a", "thread-a")).toBeUndefined();
  });
  it("uses the existing direct Workflow conversation workspace", () => {
    expect(
      resolveBoundWorkspace(
        { id: "run-c", kind: "direct", workspacePath: "/project/stage" },
        [],
        undefined,
        undefined,
      ),
    ).toBe("/project/stage");
  });
  it("does not expose SSH or a mutable Web server setup through bound previews", () => {
    expect(readOnlyPreviewTabs(["git", "files", "markdown", "web", "ssh"])).toEqual([
      "git",
      "files",
      "markdown",
    ]);
  });
});
