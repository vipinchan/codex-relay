import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";

import { BotHistoryScreen } from "@/components/bots/BotHistoryScreen";

export default function BotHistoryRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  return (
    <DesktopDetailFrame owner="bots">
      <BotHistoryScreen botId={botId} />
    </DesktopDetailFrame>
  );
}
