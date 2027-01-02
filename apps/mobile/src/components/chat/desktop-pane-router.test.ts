import { expect, it, vi } from "vitest";
vi.mock("expo-router", () => ({ router: {} }));
import { resolveDesktopPaneRoute } from "./desktop-pane-router";
it("retains real workflow and group identifiers and preview parameters", () => {
  expect(
    resolveDesktopPaneRoute({
      pathname: "/workflow-run/[id]",
      params: { id: "run", stageId: "stage" },
    }),
  ).toEqual({ pathname: "/workflow-run/[id]", params: { id: "run", stageId: "stage" } });
  expect(
    resolveDesktopPaneRoute({
      pathname: "/bot-chat/[conversationId]",
      params: { conversationId: "group", memberBotId: "bot", memberThreadId: "thread" },
    }),
  ).toEqual({
    pathname: "/bot-chat/[conversationId]",
    params: { conversationId: "group", memberBotId: "bot", memberThreadId: "thread" },
  });
  expect(resolveDesktopPaneRoute("/workflow-artifact?attemptId=f&index=2")).toEqual({
    pathname: "/workflow-artifact",
    params: { attemptId: "f", index: "2" },
  });
  expect(resolveDesktopPaneRoute("/bot/new")).toBeUndefined();
});
