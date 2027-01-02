import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.stubGlobal("React", React);
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: { models: [] } }) }));
vi.mock("@/lib/server-state", () => ({
  serverStateKeys: { models: () => ["models"] },
  serverStateQueryFns: { models: () => [] },
}));
vi.mock("./BotSessionControls", () => ({
  LockedBotSessionControls: () => <span>Locked controls</span>,
}));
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
vi.mock("@/lib/codex-relay-api", () => ({
  createUuidV4: () => "request-id",
  getCodexRelayPairingIdentity: () => "test",
}));
vi.mock("@/state/chat-store", () => ({ getComposerDraft: () => "", setComposerDraft: vi.fn() }));
vi.mock("@/components/chat/ChatComposer", () => ({
  ChatComposer: ({
    attachmentsEnabled,
    footer,
  }: {
    attachmentsEnabled?: boolean;
    footer?: React.ReactNode;
  }) => (
    <>
      <input data-shared-composer="true" data-attachments={attachmentsEnabled} />
      {footer}
    </>
  ),
}));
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
  ).toContain('data-shared-composer="true"');
  expect(
    renderToStaticMarkup(<WorkflowSupplementComposer {...props} turnId="native-turn" />),
  ).toContain('data-attachments="false"');
  expect(
    renderToStaticMarkup(<WorkflowSupplementComposer {...props} turnId="native-turn" />),
  ).toContain("Locked controls");
  expect(
    renderToStaticMarkup(<WorkflowSupplementComposer {...props} turnId="native-turn" />),
  ).not.toContain("Supplement · current execution only");
  expect(send).not.toHaveBeenCalled();
});
