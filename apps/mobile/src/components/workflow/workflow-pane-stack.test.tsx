import * as React from "react";
import { expect, it, vi } from "vitest";
vi.stubGlobal("React", React);
vi.mock("react-native", () => ({ View: () => null }));
vi.mock("./WorkflowPaneScreen", () => ({ WorkflowPaneScreen: () => null }));
import { WorkflowPaneStack } from "./WorkflowPaneStack";
import type { DesktopPaneRoute } from "@/components/chat/desktop-pane-router";
const run = { pathname: "/workflow-run/[id]", params: { id: "run" } };
const session = {
  pathname: "/bot-chat/[conversationId]",
  params: { conversationId: "p01", fromWorkflowRunId: "run" },
};
const preview = { pathname: "/bot-preview/[conversationId]", params: { conversationId: "p01" } };
function pages(pane: DesktopPaneRoute[], detail?: React.ReactNode) {
  const tree = WorkflowPaneStack({ pane, rootDetail: detail, home: <span>home</span> });
  return React.Children.toArray(tree.props.children).filter(
    React.isValidElement,
  ) as React.ReactElement<{ mode?: string }>[];
}
it("keeps the same instance screen mounted, hides it for child session, and restores it on back", () => {
  const initial = pages([run]);
  const opened = pages([run, session]);
  expect(initial).toHaveLength(1);
  expect(opened).toHaveLength(2);
  expect(opened[0]?.key).toBe(initial[0]?.key);
  expect(opened[0]?.type).toBe(React.Activity);
  expect(opened[0]?.props.mode).toBe("hidden");
  expect(opened[1]?.props.mode).toBe("visible");
  expect(pages([run])[0]?.key).toBe(initial[0]?.key);
});
it("preserves root detail and each nested screen through preview and back", () => {
  const root = <span>external instance</span>;
  const before = pages([], root)[0];
  const pushed = pages([run, session, preview], root);
  expect(pushed[0]?.key).toBe(before?.key);
  expect(pushed.map((p) => p.props.mode)).toEqual(["hidden", "hidden", "hidden", "visible"]);
  expect(pages([run, session], root)[2]?.key).toBe(pushed[2]?.key);
});
