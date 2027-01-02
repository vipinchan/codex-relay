import { expect, it } from "vitest";
import type { BotMessage } from "codex-relay/api-schema";
import { buildBotRows } from "./bot-timeline";
it("omits the completed aggregate but keeps native message segments and input cards in chronological order", () => {
  const rows = [
    { id: "user", sender: "user", status: "completed" },
    { id: "root", sender: "bot", status: "completed", runtime: { timelineProjected: true } },
    { id: "before", sender: "bot", status: "completed", runtime: { timelineParentId: "root" } },
    { id: "question", sender: "status", status: "completed" },
    { id: "after", sender: "bot", status: "completed", runtime: { timelineParentId: "root" } },
  ] as BotMessage[];
  expect(buildBotRows(rows).map((row) => row.id)).toEqual(["user", "before", "question", "after"]);
});
