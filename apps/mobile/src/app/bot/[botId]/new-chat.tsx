import { useLocalSearchParams } from "expo-router";

import { BotNewChatScreen } from "@/components/bots/BotNewChatScreen";

export default function BotNewChatRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  return <BotNewChatScreen botId={botId} />;
}
