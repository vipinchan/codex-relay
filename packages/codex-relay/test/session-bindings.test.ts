import { expect, it } from "vitest";
import { createBotStore } from "../src/bot-store.js";
it("projects canonical direct sessions and real Group member threads without a Group container row", async () => {
  const store = await createBotStore(":memory:");
  const a = await store.createBot({
    name: "A",
    color: "#123456",
    instructions: "",
    runtimeMode: "default",
  });
  const b = await store.createBot({
    name: "B",
    color: "#123456",
    instructions: "",
    runtimeMode: "default",
  });
  const direct = await store.createConversation({
    kind: "direct",
    botId: a.id,
    workspacePath: "/tmp",
  });
  const group = await store.createConversation({
    kind: "group",
    name: "Team",
    workspacePath: "/tmp",
    botIds: [a.id, b.id],
    defaultBotId: a.id,
  });
  expect(await store.listSessionBindings()).toMatchObject([
    { conversationId: direct.id, botId: a.id, threadId: null, origin: "bot" },
  ]);
  await store.setThread(group.id, a.id, "group-thread-a", 0);
  await store.setThread(group.id, b.id, "group-thread-b", 0);
  await store.setThread(direct.id, a.id, "direct-thread", 0);
  const rows = await store.listSessionBindings();
  expect(rows).toHaveLength(3);
  expect(rows.filter((r) => r.conversationId === group.id)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        botId: a.id,
        threadId: "group-thread-a",
        origin: "workflow",
        ownerName: "Team",
      }),
      expect.objectContaining({
        botId: b.id,
        threadId: "group-thread-b",
        origin: "workflow",
        ownerName: "Team",
      }),
    ]),
  );
  expect(rows.find((r) => r.conversationId === direct.id)?.threadId).toBe("direct-thread");
});
