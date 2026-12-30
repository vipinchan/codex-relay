import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.stubGlobal("React", React);
vi.mock("@/lib/app-locale", () => ({ appLocale: "en-US", isChineseAppLocale: false }));
vi.mock("react-native", () => ({
  View: ({ children }: { children: React.ReactNode }) => children,
  TextInput: ({ accessibilityLabel }: { accessibilityLabel: string }) => (
    <input aria-label={accessibilityLabel} />
  ),
  Pressable: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));
vi.mock("react-native-unistyles", () => ({ StyleSheet: { create: () => ({}) } }));
vi.mock("@/components/ui/text", () => ({
  Text: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/lib/codex-relay-api", () => ({ createUuidV4: () => "request-id" }));
import { WorkflowSupplementComposer } from "./WorkflowSupplementComposer";
it("only presents the supplemental composer for a server-confirmed active native Turn", () => {
  const send = vi.fn();
  const props = {
    conversationId: "conversation",
    attemptId: "attempt",
    send,
    onSent: async () => {},
  };
  expect(
    renderToStaticMarkup(<WorkflowSupplementComposer {...props} turnId={null} />),
  ).not.toContain("<input");
  expect(
    renderToStaticMarkup(<WorkflowSupplementComposer {...props} turnId="native-turn" />),
  ).toContain("<input");
  expect(send).not.toHaveBeenCalled();
});
