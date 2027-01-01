import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.stubGlobal("React", React);
vi.mock("react-native", () => ({
  View: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/ui/text", () => ({
  Text: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/bots/bot-ui", () => ({ botText: (_zh: string, en: string) => en }));
vi.mock("@/hooks/use-theme", () => ({ useTheme: () => ({ accent: "blue" }) }));
import { WorkflowAttemptHistory } from "./WorkflowAttemptHistory";
it("keeps rejected and accepted versions separate, with rejection evidence and exact historical text", () => {
  const base = {
    phase: "terminal" as const,
    threadId: null,
    turnId: null,
    replyId: null,
    conversationId: "abc",
    resultDigest: null,
  };
  const html = renderToStaticMarkup(
    <WorkflowAttemptHistory
      currentAttemptId="2"
      attempts={[
        {
          ...base,
          id: "1",
          ordinal: 1,
          resultText: "old output",
          decision: "reject",
          reason: "fix date",
        },
        {
          ...base,
          id: "2",
          ordinal: 2,
          resultText: "corrected output",
          decision: "approve",
          reason: null,
        },
      ]}
    />,
  );
  expect(html).toContain("v1");
  expect(html).toContain("Rejected");
  expect(html).toContain("old output");
  expect(html).toContain("fix date");
  expect(html).toContain("v2");
  expect(html).toContain("Accepted");
  expect(html).toContain("corrected output");
  expect(html).toContain("Current version");
  expect(html.indexOf("v2")).toBeLessThan(html.indexOf("v1"));
});

it("does not present an unsuccessful terminal turn as awaiting approval or its error as review feedback", () => {
  const html = renderToStaticMarkup(
    <WorkflowAttemptHistory
      currentAttemptId="retry"
      attempts={[
        {
          id: "retry",
          ordinal: 2,
          phase: "terminal",
          threadId: null,
          turnId: null,
          replyId: null,
          conversationId: "abc",
          resultDigest: null,
          resultText: null,
          decision: null,
          reason: "Turn failed or required output was unavailable",
        },
      ]}
    />,
  );
  expect(html).toContain("Execution unsuccessful");
  expect(html).toContain("Execution details");
  expect(html).not.toContain("Awaiting review");
  expect(html).not.toContain("Review feedback");
});
