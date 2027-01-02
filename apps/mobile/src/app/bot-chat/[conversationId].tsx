import { DesktopDetailFrame } from "@/components/chat/DesktopDetailFrame";
import { useDesktopNavigation } from "@/components/chat/desktop-navigation-context";
import { useLocalSearchParams } from "expo-router";

import { BotChatScreen } from "@/components/bots/BotChatScreen";

export default function BotChatRoute() {
  const {
    conversationId,
    messageId,
    memberBotId,
    memberThreadId,
    fromGroup,
    fromWorkflowRunId,
    openPreview,
  } = useLocalSearchParams<{
    conversationId: string;
    messageId?: string;
    memberBotId?: string;
    memberThreadId?: string;
    fromGroup?: string;
    fromWorkflowRunId?: string;
    openPreview?: string;
  }>();
  const desktop = useDesktopNavigation();
  return (
    <DesktopDetailFrame>
      <BotChatScreen
        key={conversationId + ":" + (memberThreadId ?? memberBotId ?? "")}
        embedded={!!desktop}
        conversationId={conversationId}
        messageId={messageId}
        memberBotId={memberBotId}
        memberThreadId={memberThreadId}
        fromGroup={fromGroup === "1"}
        fromWorkflowRunId={fromWorkflowRunId}
        initialPreview={openPreview === "1"}
      />
    </DesktopDetailFrame>
  );
}
