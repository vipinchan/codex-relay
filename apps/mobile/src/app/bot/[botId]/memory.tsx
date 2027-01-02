import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";

import { BotMemoryScreen } from "@/components/bots/BotMemoryScreen";

export default function BotMemoryRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  return (
    <DesktopDetailFrame owner="bots">
      <BotMemoryScreen botId={botId} />
    </DesktopDetailFrame>
  );
}
