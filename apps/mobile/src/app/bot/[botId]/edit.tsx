import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";

import { BotEditorScreen } from "@/components/bots/BotEditorScreen";

export default function EditBotRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  return (
    <DesktopDetailFrame owner="bots">
      <BotEditorScreen botId={botId} />
    </DesktopDetailFrame>
  );
}
