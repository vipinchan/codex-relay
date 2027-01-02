import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";

import { BotNewChatScreen } from "@/components/bots/BotNewChatScreen";

export default function BotNewChatRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  return (
    <DesktopDetailFrame owner="bots">
      <BotNewChatScreen botId={botId} />
    </DesktopDetailFrame>
  );
}
