import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Bot, BotConversation } from "codex-relay/api-schema";
import { useRef, useState } from "react";
import { Alert, View } from "react-native";

import { ChatComposer } from "@/components/chat/ChatComposer";
import { ChatControls } from "@/components/chat/ChatControls";
import { modelForSelection, reasoningEffortForModel } from "@/components/chat/model-picker-options";
import {
  getBotConversationRuntime as rawGetBotConversationRuntime,
  getCodexRelayCacheIdentity,
  getCodexRelayPairingIdentity,
  listSkills as rawListSkills,
  updateBotConversationPreferences as rawUpdateBotConversationPreferences,
  type BotConversationPreferencesPatch,
} from "@/lib/codex-relay-api";
import { serverStateKeys, serverStateQueryFns } from "@/lib/server-state";

import { botComposerKey } from "./bot-direct-compose";
import { LockedBotSessionControls, type FrozenRole } from "./BotSessionControls";
import { BotSubmissionRetry } from "./BotSubmissionRetry";
import { botError, botText } from "./bot-ui";
import { useBotSubmission } from "./use-bot-submission";

export function BotDirectComposer({
  conversation,
  bot,
  isFocused,
  hasRunning,
  onCancel,
  onSent,
  workflowLocked = false,
  member,
  frozenRole,
  onAttachFile,
  uploadingFile = false,
}: {
  conversation: BotConversation;
  bot: Bot;
  isFocused: boolean;
  hasRunning: boolean;
  onCancel: () => void;
  onSent: () => Promise<void>;
  workflowLocked?: boolean;
  member?: { botId: string; threadId: string; workspacePath: string };
  frozenRole?: FrozenRole;
  onAttachFile?: () => Promise<void>;
  uploadingFile?: boolean;
}) {
  const { getBotConversationRuntime, listSkills, updateBotConversationPreferences } =
    useComputerOperations({
      getBotConversationRuntime: rawGetBotConversationRuntime,
      listSkills: rawListSkills,
      updateBotConversationPreferences: rawUpdateBotConversationPreferences,
    });

  const queryClient = useQueryClient();
  const serverUrl = getCodexRelayCacheIdentity();
  const composerId = botComposerKey(
    getCodexRelayPairingIdentity(),
    member ? JSON.stringify([conversation.id, member.botId, member.threadId]) : conversation.id,
  );
  const workspacePath = member?.workspacePath ?? conversation.workspacePath;
  const configLocked = workflowLocked || !!member;
  const preferenceTail = useRef(Promise.resolve());
  const preferenceWrites = useRef(0);
  const [savingPreferences, setSavingPreferences] = useState(0);
  const [optimisticPreferences, setOptimisticPreferences] =
    useState<BotConversation["preferences"]>();
  const desiredPreferences = useRef<BotConversation["preferences"] | undefined>(undefined);
  const modelsQuery = useQuery({
    queryKey: serverStateKeys.models(),
    queryFn: serverStateQueryFns.models,
  });
  const limitsQuery = useQuery({
    queryKey: serverStateKeys.rateLimits(),
    queryFn: serverStateQueryFns.rateLimits,
  });
  const skillsQuery = useQuery({
    queryKey: ["bot-skills", serverUrl, workspacePath],
    queryFn: () => listSkills(workspacePath),
    enabled: !configLocked,
  });
  const runtimeQuery = useQuery({
    queryKey: ["bot-conversation-runtime", serverUrl, conversation.id],
    queryFn: () => getBotConversationRuntime(conversation.id),
    enabled: !member,
    refetchInterval: !member && isFocused ? (hasRunning ? 1500 : 4000) : false,
  });
  const models = modelsQuery.data?.models ?? [];
  const preferences = optimisticPreferences ?? conversation.preferences;
  const selectedModel = workflowLocked ? frozenRole?.model : (preferences.model ?? bot.model);
  const model = modelForSelection(models, selectedModel);
  const modelChanged = !!preferences.model && preferences.model !== bot.model;
  const effort = reasoningEffortForModel(
    model,
    workflowLocked
      ? frozenRole?.reasoningEffort
      : (preferences.reasoningEffort ?? (modelChanged ? undefined : bot.reasoningEffort)),
  );
  const tier = workflowLocked
    ? frozenRole?.serviceTier
    : "serviceTier" in preferences
      ? (preferences.serviceTier ?? undefined)
      : modelChanged
        ? undefined
        : bot.serviceTier;
  const supportsImages = !model?.inputModalities || model.inputModalities.includes("image");
  const running =
    hasRunning ||
    (!member &&
      (runtimeQuery.data?.runtimeState === "running" ||
        runtimeQuery.data?.runtimeState === "queued"));
  const { attaching, sending, pending, error, attachImages, send, discardPending } =
    useBotSubmission({
      composerId,
      conversationId: conversation.id,
      supportsImages,
      mentionBotIds: member ? [member.botId] : undefined,
      expectedMemberThreadId: member?.threadId,
      isBlocked: () => preferenceWrites.current > 0 || uploadingFile || (workflowLocked && running),
      onSent: async () => {
        void queryClient.invalidateQueries({
          queryKey: ["bot-conversation-runtime", serverUrl, conversation.id],
        });
        await onSent();
      },
    });

  function changePreferences(patch: BotConversationPreferencesPatch) {
    if (configLocked) return;
    const key = ["bot-conversation", serverUrl, conversation.id];
    preferenceWrites.current++;
    setSavingPreferences((count) => count + 1);
    const next = { ...(desiredPreferences.current ?? conversation.preferences) };
    for (const [field, value] of Object.entries(patch)) {
      if (value === null && field !== "serviceTier") delete next[field as keyof typeof next];
      else if (value !== undefined) Object.assign(next, { [field]: value });
    }
    desiredPreferences.current = next;
    setOptimisticPreferences(next);
    preferenceTail.current = preferenceTail.current.then(async () => {
      try {
        await updateBotConversationPreferences(conversation.id, patch);
      } catch (caught) {
        Alert.alert(
          botText("会话配置保存失败", "Could not save conversation settings"),
          botError(caught),
        );
      } finally {
        if (preferenceWrites.current === 1) {
          await queryClient.invalidateQueries({ queryKey: key });
          if (preferenceWrites.current === 1) {
            desiredPreferences.current = undefined;
            setOptimisticPreferences(undefined);
          }
          void queryClient.invalidateQueries({
            queryKey: ["bot-conversation-runtime", serverUrl, conversation.id],
          });
        }
        preferenceWrites.current--;
        setSavingPreferences((count) => count - 1);
      }
    });
  }

  return (
    <View>
      <BotSubmissionRetry
        pending={pending}
        error={error}
        sending={sending}
        onRetry={() => {
          if (pending) void send(pending);
        }}
        onDiscard={discardPending}
      />
      <ChatComposer
        composerThreadId={composerId}
        collaborationMode="default"
        placeholder={botText(`发消息给 ${bot.name}`, `Message ${bot.name}`)}
        disabled={
          sending ||
          !!pending ||
          savingPreferences > 0 ||
          uploadingFile ||
          (workflowLocked && running)
        }
        inputEditable
        isAttachingImage={attaching || uploadingFile}
        isRunning={workflowLocked ? false : running}
        contextWindowUsage={
          member ? undefined : (runtimeQuery.data?.contextWindowUsage ?? undefined)
        }
        footer={
          configLocked ? (
            <LockedBotSessionControls
              models={models}
              role={
                workflowLocked
                  ? frozenRole
                  : {
                      model: selectedModel,
                      reasoningEffort: effort,
                      serviceTier: tier,
                      runtimeMode: preferences.runtimeMode ?? bot.runtimeMode,
                    }
              }
            />
          ) : (
            <ChatControls
              models={models}
              runtimeMode={preferences.runtimeMode ?? bot.runtimeMode}
              selectedModel={selectedModel}
              selectedReasoningEffort={effort}
              selectedServiceTier={tier}
              onRuntimeModeChange={(runtimeMode) => changePreferences({ runtimeMode })}
              onSelectedModelChange={(nextModel, nextEffort) => {
                const next = models.find((item) => item.model === nextModel);
                changePreferences({
                  model: nextModel,
                  reasoningEffort: reasoningEffortForModel(next, nextEffort) ?? null,
                  serviceTier: next?.serviceTiers.some((item) => item.id === tier) ? tier : null,
                });
              }}
              onSelectedReasoningEffortChange={(reasoningEffort) =>
                changePreferences({ reasoningEffort: reasoningEffort ?? null })
              }
              onSelectedServiceTierChange={(serviceTier) =>
                changePreferences({ serviceTier: serviceTier ?? null })
              }
            />
          )
        }
        onAttachImage={attachImages}
        onAttachFile={onAttachFile}
        onCancel={onCancel}
        onSend={() => void send()}
        onRefreshUsageStatus={() => {
          if (!member) void runtimeQuery.refetch();
          void limitsQuery.refetch();
        }}
        queuedPrompts={[]}
        rateLimitBuckets={limitsQuery.data?.buckets ?? []}
        skills={configLocked ? [] : (skillsQuery.data?.skills ?? [])}
        skillsLoadState={
          skillsQuery.isPending ? "loading" : skillsQuery.isError ? "failed" : "loaded"
        }
        workspacePath={workspacePath}
      />
    </View>
  );
}
