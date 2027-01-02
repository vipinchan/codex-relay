import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useLocalSearchParams } from "expo-router";

import { BotDefinitionEditorScreen } from "@/components/bots/BotDefinitionEditorScreen";

export default function BotDefinitionRoute() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  return (
    <DesktopDetailFrame owner="bots">
      <BotDefinitionEditorScreen botId={botId} />
    </DesktopDetailFrame>
  );
}
