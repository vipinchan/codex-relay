import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";

import { NewChatWorkspaceScreen } from "@/components/chat/NewChatWorkspaceScreen";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import {
  createBotConversation as rawCreateBotConversation,
  getCodexRelayCacheIdentity,
} from "@/lib/codex-relay-api";

export function BotNewChatScreen({ botId }: { botId: string }) {
  const { createBotConversation } = useComputerOperations({
    createBotConversation: rawCreateBotConversation,
  });
  const queryClient = useQueryClient();
  const serverUrl = getCodexRelayCacheIdentity();

  async function createChat(workspacePath: string) {
    const conversation = await createBotConversation({ kind: "direct", botId, workspacePath });
    if (serverUrl !== getCodexRelayCacheIdentity()) return;
    queryClient.setQueryData(["bot-conversation", serverUrl, conversation.id], conversation);
    void queryClient.invalidateQueries({ queryKey: ["bot-conversations", serverUrl] });
    router.replace({
      pathname: "/bot-chat/[conversationId]",
      params: { conversationId: conversation.id },
    });
  }

  return <NewChatWorkspaceScreen onCreate={createChat} />;
}
