import { useLocalSearchParams } from "expo-router";

import { BotPreviewScreen } from "@/components/bots/BotPreviewScreen";

export default function BotPreviewRoute() {
  const { conversationId, filePath, memberBotId, memberThreadId } = useLocalSearchParams<{
    conversationId: string;
    filePath?: string;
    memberBotId?: string;
    memberThreadId?: string;
  }>();
  return <BotPreviewScreen conversationId={conversationId} filePath={filePath} memberBotId={memberBotId} memberThreadId={memberThreadId} />;
}
