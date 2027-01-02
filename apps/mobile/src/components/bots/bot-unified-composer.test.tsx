import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { Bot, BotConversation } from "codex-relay/api-schema";
vi.stubGlobal("React", React);
const captured = vi.hoisted(() => ({ submission: vi.fn() }));
vi.mock("react-native", () => ({
  View: ({ children }: { children: React.ReactNode }) => children,
  Alert: { alert: vi.fn() },
}));
vi.mock("react-native-unistyles", () => ({ StyleSheet: { create: () => ({}) } }));
vi.mock("@/components/ui/text", () => ({
  Text: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/hooks/use-computer-operations", () => ({ useComputerOperations: (x: unknown) => x }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({}),
  useQuery: () => ({ data: undefined }),
}));
vi.mock("@/lib/server-state", () => ({
  serverStateKeys: { models: () => ["models"], rateLimits: () => ["limits"] },
  serverStateQueryFns: { models: vi.fn(), rateLimits: vi.fn() },
}));
vi.mock("@/lib/codex-relay-api", () => ({
  getCodexRelayCacheIdentity: () => "fixture",
  getCodexRelayPairingIdentity: () => "test",
  getBotConversationRuntime: vi.fn(),
  listSkills: vi.fn(),
  updateBotConversationPreferences: vi.fn(),
}));
vi.mock("./bot-ui", () => ({ botText: (_: string, en: string) => en, botError: String }));
vi.mock("./BotSubmissionRetry", () => ({ BotSubmissionRetry: () => null }));
vi.mock("./use-bot-submission", () => ({
  useBotSubmission: (input: unknown) => {
    captured.submission(input);
    return {};
  },
}));
vi.mock("@/components/chat/ChatComposer", () => ({
  ChatComposer: ({
    placeholder,
    footer,
    workspacePath,
  }: {
    placeholder: string;
    footer: React.ReactNode;
    workspacePath: string;
  }) => (
    <div data-workspace={workspacePath}>
      {placeholder}
      {footer}
    </div>
  ),
}));
vi.mock("@/components/chat/ChatControls", () => ({
  ChatControls: ({
    readOnly,
    selectedModel,
    runtimeMode,
  }: {
    readOnly?: boolean;
    selectedModel?: string;
    runtimeMode: string;
  }) => (
    <span data-locked={String(!!readOnly)}>
      {selectedModel}:{runtimeMode}
    </span>
  ),
}));
import { BotDirectComposer } from "./BotDirectComposer";
const bot = {
  id: "member",
  name: "Reviewer",
  model: "member-model",
  runtimeMode: "default",
} as Bot;
const conversation = {
  id: "conversation",
  kind: "direct",
  workspacePath: "/fixture",
  preferences: {},
} as BotConversation;
const common = {
  bot,
  conversation,
  isFocused: true,
  hasRunning: false,
  onCancel: vi.fn(),
  onSent: async () => {},
};
it("reuses the independent BOT composer while pinning Group member routing and workspace", () => {
  expect(renderToStaticMarkup(<BotDirectComposer {...common} />)).toContain('data-locked="false"');
  captured.submission.mockClear();
  const member = { botId: "member", threadId: "member-thread", workspacePath: "/fixture/member" };
  const result = renderToStaticMarkup(
    <BotDirectComposer
      {...common}
      conversation={{ ...conversation, kind: "group" }}
      member={member}
    />,
  );
  expect(result).toContain("Message Reviewer");
  expect(result).not.toMatch(
    /Using member BOT settings|Using BOT defaults|Using conversation settings|Changes apply to the next task/,
  );
  expect(result).toContain('data-workspace="/fixture/member"');
  expect(result).toContain('data-locked="true"');
  expect(captured.submission).toHaveBeenCalledWith(
    expect.objectContaining({
      conversationId: "conversation",
      mentionBotIds: ["member"],
      expectedMemberThreadId: "member-thread",
    }),
  );
});
it("uses the frozen Pipeline configuration rather than current BOT defaults", () => {
  const result = renderToStaticMarkup(
    <BotDirectComposer
      {...common}
      workflowLocked
      frozenRole={{ model: "frozen-model", runtimeMode: "auto" }}
    />,
  );
  expect(result).toContain('data-locked="true"');
  expect(result).toContain("frozen-model:auto");
  expect(result).not.toContain("Collaborative stage · frozen BOT settings");
  expect(result).not.toContain("member-model");
});

it.each([
  ["independent BOT defaults", {}, false],
  ["independent BOT preferences", { model: "override-model" }, false],
  ["Pipeline collaborative BOT", {}, true],
] as const)(
  "keeps the common input free of redundant configuration labels: %s",
  (_name, preferences, workflowLocked) => {
    const result = renderToStaticMarkup(
      <BotDirectComposer
        {...common}
        conversation={{ ...conversation, preferences }}
        workflowLocked={workflowLocked}
        frozenRole={workflowLocked ? { model: "frozen-model", runtimeMode: "auto" } : undefined}
      />,
    );
    expect(result).toContain("Message Reviewer");
    expect(result).not.toMatch(
      /Using BOT defaults|Using conversation settings|Changes apply to the next task/,
    );
    expect(result).toContain(`data-locked="${workflowLocked}"`);
  },
);
