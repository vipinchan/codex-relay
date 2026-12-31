import type { BotMessage } from "codex-relay/api-schema";
export function groupMemberMessages(messages: BotMessage[], botId: string, threadId: string) {
  const replies = messages.filter(
    (m) => m.sender === "bot" && m.botId === botId && m.runtime?.threadId === threadId,
  );
  const ids = new Set(replies.map((m) => m.id));
  const prompts = new Set(replies.map((m) => m.replyToMessageId));
  return messages.filter(
    (m) =>
      ids.has(m.id) ||
      (m.sender === "user" && prompts.has(m.id)) ||
      (m.sender === "status" && m.botId === botId &&
        (m.activity ? m.activity.threadId === threadId && (prompts.has(m.replyToMessageId) || ids.has(m.replyToMessageId ?? "")) : ids.has(m.replyToMessageId ?? ""))),
  );
}

export function groupMemberReturnAction(fromGroup: boolean, canGoBack: boolean) {
  return fromGroup && canGoBack ? "back" : "replace";
}
