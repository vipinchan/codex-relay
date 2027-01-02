import type { BotMessage } from "codex-relay/api-schema";
import { inputRequestQuestions } from "../chat/input-request-answers";

// Bind actual pending protocol events to a running reply and its native Thread;
// text that looks like a questionnaire is never considered a request.
export function pendingBotInputRequest(messages: readonly BotMessage[]) {
  for (const message of messages) {
    const activity = message.activity;
    const details = activity?.details;
    if (
      activity?.kind !== "structuredUserInput" ||
      typeof details?.approvalId !== "string" ||
      details.approvalResolved ||
      details.approvalDecision
    )
      continue;
    const reply = messages.find(
      (m) =>
        m.sender === "bot" &&
        m.status === "running" &&
        m.replyToMessageId === message.replyToMessageId &&
        m.runtime?.threadId === activity.threadId,
    );
    if (!reply) continue;
    const questions = inputRequestQuestions(details.questions);
    if (questions.length)
      return {
        id: details.approvalId,
        questions,
        threadId: activity.threadId,
        messageId: message.id,
      };
  }
}
