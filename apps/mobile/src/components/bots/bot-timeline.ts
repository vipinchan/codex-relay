import type { BotMessage } from "codex-relay/api-schema";

// The aggregate remains available to the existing workflow gate, but the
// conversation displays the persisted native text items at their real positions.
export const buildBotRows = (messages: BotMessage[]) =>
  messages.filter(
    (message) => !(message.status === "completed" && message.runtime?.timelineProjected),
  );
