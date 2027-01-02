import type { Bot, CodexModel } from "codex-relay/api-schema";
import { ChatControls } from "@/components/chat/ChatControls";
import { Text } from "@/components/ui/text";
import { botText } from "./bot-ui";

export type FrozenRole = Pick<Bot, "model" | "reasoningEffort" | "serviceTier"> & {
  runtimeMode: string;
};
const noop = () => {};

/** Display the same controls as a direct BOT session without mutating a shared/frozen configuration. */
export function LockedBotSessionControls({
  role,
  models,
}: {
  role?: FrozenRole;
  models: CodexModel[];
}) {
  if (!role) return <Text>{botText("配置待加载", "Loading settings")}</Text>;
  const mode = role.runtimeMode;
  if (mode !== "default" && mode !== "on-request" && mode !== "auto" && mode !== "full-access")
    return <Text>{botText("配置待确认", "Settings unconfirmed")}</Text>;
  return (
    <ChatControls
      readOnly
      models={models}
      runtimeMode={mode}
      selectedModel={role.model}
      selectedReasoningEffort={role.reasoningEffort}
      selectedServiceTier={role.serviceTier}
      onRuntimeModeChange={noop}
      onSelectedModelChange={noop}
      onSelectedReasoningEffortChange={noop}
      onSelectedServiceTierChange={noop}
    />
  );
}
