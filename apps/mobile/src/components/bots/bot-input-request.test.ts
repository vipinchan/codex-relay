import { describe, it, expect } from "vitest";
import type { BotMessage } from "codex-relay/api-schema";
import { pendingBotInputRequest } from "./bot-input-request";
const reply = {
  id: "reply",
  sender: "bot",
  status: "running",
  replyToMessageId: "user",
  runtime: { threadId: "thread" },
} as BotMessage;
const question = {
  id: "question",
  sender: "status",
  status: "completed",
  replyToMessageId: "user",
  activity: {
    id: "event",
    threadId: "thread",
    kind: "structuredUserInput",
    role: "status",
    content: "Input requested",
    details: {
      approvalId: "request",
      approvalKind: "structuredUserInput",
      questions: [
        {
          id: "source",
          question: "Which source?",
          mode: "single",
          options: [{ label: "A" }, { label: "B" }],
        },
      ],
    },
  },
} as unknown as BotMessage;
describe("native BOT input request projection", () => {
  it("presents only a real live unresolved request, not rendered prose", () => {
    expect(pendingBotInputRequest([reply, question])?.id).toBe("request");
    expect(
      pendingBotInputRequest([reply, { ...question, activity: undefined, content: "已弹出问题" }]),
    ).toBeUndefined();
    expect(pendingBotInputRequest([{ ...reply, status: "completed" }, question])).toBeUndefined();
    expect(
      pendingBotInputRequest([
        reply,
        {
          ...question,
          activity: {
            ...question.activity!,
            details: { ...question.activity!.details, approvalResolved: true },
          },
        },
      ]),
    ).toBeUndefined();
  });
  it("does not route another member's request through this member's reply", () => {
    expect(
      pendingBotInputRequest([
        { ...reply, runtime: { ...reply.runtime!, threadId: "other" } },
        question,
      ]),
    ).toBeUndefined();
  });
});
