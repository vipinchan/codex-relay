import { expect, it } from "vitest";
import type { BotMessage } from "codex-relay/api-schema";
import {
  groupMemberMessages,
  groupMemberReturnAction,
  groupMemberAvatarRoute,
} from "./group-member-session";
it("projects only replies on the exact native member thread and their original user turns", () => {
  const base = {
    conversationId: "g",
    seq: 1,
    status: "completed",
    content: "",
    createdAt: "2026-12-28T00:00:00Z",
    requestId: null,
  } as const;
  const message = (partial: Partial<BotMessage>): BotMessage => ({
    ...base,
    id: "id",
    sender: "bot",
    botId: "b",
    replyToMessageId: null,
    ...partial,
  });
  const all = [
    message({ id: "u1", sender: "user", botId: null }),
    message({ id: "old", replyToMessageId: "u1", runtime: { threadId: "old" } }),
    message({ id: "u2", sender: "user", botId: null }),
    message({ id: "new", replyToMessageId: "u2", runtime: { threadId: "new" } }),
    message({
      id: "input",
      sender: "status",
      replyToMessageId: "u2",
      activity: {
        id: "q",
        threadId: "new",
        kind: "structuredUserInput",
        role: "status",
        content: "",
        createdAt: base.createdAt,
      },
    }),
    message({
      id: "old-input",
      sender: "status",
      replyToMessageId: "u2",
      activity: {
        id: "oldq",
        threadId: "old",
        kind: "structuredUserInput",
        role: "status",
        content: "",
        createdAt: base.createdAt,
      },
    }),
    message({
      id: "other",
      replyToMessageId: "u2",
      botId: "other",
      runtime: { threadId: "other" },
    }),
  ];
  expect(groupMemberMessages(all, "b", "new").map((x) => x.id)).toEqual(["u2", "new", "input"]);
});

it("returns to the existing group if opened from its member list; otherwise replaces the member route", () => {
  expect(groupMemberReturnAction(true, true)).toBe("back");
  expect(groupMemberReturnAction(true, false)).toBe("replace");
  expect(groupMemberReturnAction(false, true)).toBe("replace");
});

it("routes a reply avatar to the exact original group member thread", () => {
  const message = {
    conversationId: "g",
    sender: "bot",
    botId: "b",
    runtime: { threadId: "old" },
  } as BotMessage;
  expect(groupMemberAvatarRoute(message)).toEqual({
    pathname: "/bot-chat/[conversationId]",
    params: { conversationId: "g", memberBotId: "b", memberThreadId: "old", fromGroup: "1" },
  });
  expect(groupMemberAvatarRoute({ ...message, runtime: undefined })).toBeUndefined();
  expect(groupMemberAvatarRoute({ ...message, sender: "user" })).toBeUndefined();
  expect(groupMemberAvatarRoute({ ...message, botId: null })).toBeUndefined();
});
