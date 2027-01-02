import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { BotEditorScreen } from "@/components/bots/BotEditorScreen";

export default function NewBotRoute() {
  return (
    <DesktopDetailFrame owner="bots">
      <BotEditorScreen />
    </DesktopDetailFrame>
  );
}
