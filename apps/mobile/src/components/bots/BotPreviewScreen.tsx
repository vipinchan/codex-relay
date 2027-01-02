import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useDesktopPaneRouter } from "@/components/chat/desktop-pane-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { FileWorkspacePreviewTab } from "@/components/chat/workspace-preview/FileWorkspacePreviewTab";
import { MarkdownWorkspacePreviewTab } from "@/components/chat/workspace-preview/MarkdownWorkspacePreviewTab";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import {
  getBotConversation as rawGetBotConversation,
  getBotConversationRuntime as rawGetBotConversationRuntime,
  getBotDefinition as rawGetBotDefinition,
  getCodexRelayCacheIdentity,
  getWorkflowRun as rawGetWorkflowRun,
  listBotSessionBindings as rawListBotSessionBindings,
  resetBotConversationContext as rawResetBotConversationContext,
  resetBotConversationPreferences as rawResetBotConversationPreferences,
  updateBot as rawUpdateBot,
} from "@/lib/codex-relay-api";

import { BotPage, BotPreviewTabs, BotRow, botError, botText } from "./bot-ui";
import { botPreviewMarkdownPath } from "./bot-preview-path";
import { BotGroupSettingsScreen } from "./BotGroupSettingsScreen";
import {
  BotConfigurationRow,
  BotPreferredCapabilities,
  BotPreviewDisclosure,
  BotRolePreview,
} from "./BotDefinitionPreview";

type PreviewTab = "definition" | "files" | "document";

export function BotPreviewScreen({
  conversationId,
  filePath,
  memberBotId,
  memberThreadId,
}: {
  conversationId: string;
  filePath?: string;
  memberBotId?: string;
  memberThreadId?: string;
}) {
  const router = useDesktopPaneRouter();
  const {
    getBotConversation,
    getBotConversationRuntime,
    getBotDefinition,
    getWorkflowRun,
    listBotSessionBindings,
    resetBotConversationContext,
    resetBotConversationPreferences,
    updateBot,
  } = useComputerOperations({
    getBotConversation: rawGetBotConversation,
    getBotConversationRuntime: rawGetBotConversationRuntime,
    getBotDefinition: rawGetBotDefinition,
    getWorkflowRun: rawGetWorkflowRun,
    listBotSessionBindings: rawListBotSessionBindings,
    resetBotConversationContext: rawResetBotConversationContext,
    resetBotConversationPreferences: rawResetBotConversationPreferences,
    updateBot: rawUpdateBot,
  });

  const theme = useTheme();
  const queryClient = useQueryClient();
  const serverUrl = getCodexRelayCacheIdentity();
  const [tab, setTab] = useState<PreviewTab>(filePath ? "document" : "definition");
  const [focused, setFocused] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [updatingDefaults, setUpdatingDefaults] = useState(false);
  const conversationQuery = useQuery({
    queryKey: ["bot-conversation", serverUrl, conversationId],
    queryFn: () => getBotConversation(conversationId),
    enabled: focused,
  });
  const conversation = conversationQuery.data;
  const memberSession = conversation?.kind === "group" && !!memberBotId && !!memberThreadId;
  const workflowReadOnly = !!conversation?.workflow || memberSession;
  const runId = conversation?.workflow?.runId;
  const runQuery = useQuery({
    queryKey: ["workflow-run", serverUrl, runId],
    queryFn: () => getWorkflowRun(runId!),
    enabled: !!runId && focused,
  });
  const groupMemberQuery = useQuery({
    queryKey: ["session-bindings", serverUrl],
    queryFn: listBotSessionBindings,
    enabled: conversation?.kind === "group" && !!memberBotId && !!memberThreadId && focused,
  });
  const groupMemberBinding = groupMemberQuery.data?.find(
    (b) =>
      b.kind === "group" &&
      b.conversationId === conversationId &&
      b.botId === memberBotId &&
      b.threadId === memberThreadId,
  );

  const botId =
    conversation?.kind === "direct" ? conversation.botId : (groupMemberBinding?.botId ?? null);
  const workspacePath = memberSession
    ? groupMemberBinding?.workspacePath
    : conversation?.workspacePath;
  const stage = runQuery.data?.stages.find((item) => item.id === conversation?.workflow?.stageId);
  const frozenRole =
    stage?.producerConfig?.id === botId
      ? stage?.producerConfig
      : stage?.reviewerConfig?.id === botId
        ? stage?.reviewerConfig
        : undefined;
  const definitionQuery = useQuery({
    queryKey: ["bot-definition", serverUrl, botId],
    queryFn: () => getBotDefinition(botId!),
    enabled: !!botId && focused,
    refetchInterval: focused ? 4000 : false,
    refetchOnWindowFocus: true,
  });
  const runtimeQuery = useQuery({
    queryKey: ["bot-conversation-runtime", serverUrl, conversationId],
    queryFn: () => getBotConversationRuntime(conversationId),
    enabled: !!botId && !memberSession && focused,
    refetchInterval: focused && !memberSession ? 1500 : false,
  });
  const definition = definitionQuery.data;
  const runtime = memberSession ? undefined : runtimeQuery.data;
  const activeRevision = runtime?.active?.definitionRevision;
  const nextRevision = runtime?.next?.definitionRevision;
  const latestRevision = definition?.status === "valid" ? definition.revision : undefined;
  const canReset = !workflowReadOnly && runtime?.runtimeState === "idle" && !!runtime.threadId;
  const markdownPath = filePath ? botPreviewMarkdownPath(filePath, workspacePath) : undefined;

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void queryClient.invalidateQueries({
        queryKey: ["bot-conversation", serverUrl, conversationId],
      });
      if (runId)
        void queryClient.invalidateQueries({ queryKey: ["workflow-run", serverUrl, runId] });
      if (botId) {
        void queryClient.invalidateQueries({ queryKey: ["bot-definition", serverUrl, botId] });
        void queryClient.invalidateQueries({
          queryKey: ["bot-conversation-runtime", serverUrl, conversationId],
        });
      }
      return () => setFocused(false);
    }, [botId, conversationId, queryClient, serverUrl, runId]),
  );
  const hasSessionPreferences =
    !workflowReadOnly &&
    !!conversation &&
    Object.values(conversation.preferences).some((value) => value !== undefined);

  async function restoreBotDefaults() {
    if (!hasSessionPreferences || updatingDefaults) return;
    setUpdatingDefaults(true);
    try {
      await resetBotConversationPreferences(conversationId);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["bot-conversation", serverUrl, conversationId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["bot-conversation-runtime", serverUrl, conversationId],
        }),
      ]);
    } catch (error) {
      Alert.alert(botText("无法恢复默认设置", "Couldn’t restore defaults"), botError(error));
    } finally {
      setUpdatingDefaults(false);
    }
  }

  function promoteSessionPreferences() {
    if (!botId || !runtime || !latestRevision || !hasSessionPreferences || updatingDefaults) return;
    Alert.alert(
      botText("设为 BOT 默认配置", "Set as BOT defaults"),
      botText(
        "当前会话的模型与运行设置将成为这个 BOT 在其他私聊和群聊中的默认值。",
        "This conversation’s model and runtime settings will become defaults for this BOT in other chats and groups.",
      ),
      [
        { text: botText("取消", "Cancel"), style: "cancel" },
        {
          text: botText("设为默认", "Set defaults"),
          onPress: () => {
            setUpdatingDefaults(true);
            void (async () => {
              try {
                await updateBot(botId, {
                  model: runtime.next.requestedModel ?? null,
                  reasoningEffort: runtime.next.reasoningEffort ?? null,
                  serviceTier: runtime.next.serviceTier ?? null,
                  runtimeMode: runtime.next.runtimeMode ?? "default",
                  expectedRevision: latestRevision,
                });
              } catch (error) {
                Alert.alert(botText("无法设置默认值", "Couldn’t set defaults"), botError(error));
                return;
              }
              try {
                await resetBotConversationPreferences(conversationId);
              } catch (error) {
                Alert.alert(
                  botText("BOT 默认值已保存", "BOT defaults saved"),
                  `${botText("当前会话的临时设置仍在：", "This conversation still has temporary settings: ")}${botError(error)}`,
                );
              } finally {
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: ["bots", serverUrl] }),
                  queryClient.invalidateQueries({ queryKey: ["bot-definition", serverUrl, botId] }),
                  queryClient.invalidateQueries({
                    queryKey: ["bot-conversation", serverUrl, conversationId],
                  }),
                  queryClient.invalidateQueries({
                    queryKey: ["bot-conversation-runtime", serverUrl, conversationId],
                  }),
                ]);
              }
            })().finally(() => setUpdatingDefaults(false));
          },
        },
      ],
    );
  }

  async function resetContext() {
    if (!canReset || resetting) return;
    Alert.alert(
      botText("重新开始执行上下文", "Restart execution context"),
      botText(
        "将为这个 BOT 建立新的执行会话。聊天记录和记忆会保留。",
        "Start a new execution session for this BOT. Chat history and memories are kept.",
      ),
      [
        { text: botText("取消", "Cancel"), style: "cancel" },
        {
          text: botText("重新开始", "Restart"),
          onPress: () => {
            setResetting(true);
            void resetBotConversationContext(conversationId)
              .then(async () => {
                await queryClient.invalidateQueries({
                  queryKey: ["bot-conversation-runtime", serverUrl, conversationId],
                });
              })
              .catch((error) =>
                Alert.alert(botText("无法重新开始", "Couldn’t restart"), botError(error)),
              )
              .finally(() => setResetting(false));
          },
        },
      ],
    );
  }

  if (conversation?.kind === "group" && !memberSession) {
    return (
      <BotGroupSettingsScreen
        key={`${serverUrl}:${conversationId}`}
        conversation={conversation}
        filePath={filePath}
        memberBinding={groupMemberBinding}
        memberSession={!!memberBotId && !!memberThreadId}
      />
    );
  }

  return (
    <BotPage title={botText("会话配置", "Session settings")}>
      <BotPreviewTabs<PreviewTab>
        tabs={[
          { id: "definition", label: botText("BOT 定义", "BOT definition") },
          { id: "files", label: botText("工作区文件", "Workspace files") },
          ...(filePath ? [{ id: "document" as const, label: botText("文档", "Document") }] : []),
        ]}
        selected={tab}
        onSelect={setTab}
      />
      {conversationQuery.error ? (
        <Text style={styles.error}>{botError(conversationQuery.error)}</Text>
      ) : null}
      {tab === "document" ? (
        markdownPath ? (
          <MarkdownWorkspacePreviewTab
            target={{ path: markdownPath, workspacePath: workspacePath }}
            workspacePath={workspacePath}
          />
        ) : (
          <Text style={styles.error}>
            {conversation
              ? botText("文档路径不在当前工作区。", "Document is outside this workspace.")
              : botText("正在读取工作区…", "Loading workspace…")}
          </Text>
        )
      ) : tab === "files" ? (
        workspacePath ? (
          <FileWorkspacePreviewTab workspacePath={workspacePath} readOnly={workflowReadOnly} />
        ) : (
          <Text style={styles.hint}>{botText("正在读取工作区…", "Loading workspace…")}</Text>
        )
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {botId || memberSession ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.cardTitle}>{botText("会话归属", "Session associations")}</Text>
              {botId ? (
                <BotRow
                  title={botText("关联 BOT", "Associated BOT")}
                  subtitle={
                    definition?.definition.name ??
                    groupMemberBinding?.botName ??
                    botText("查看 BOT 资料", "View BOT profile")
                  }
                  onPress={() => router.push({ pathname: "/bot/[botId]", params: { botId } })}
                />
              ) : (
                <Text style={styles.hint}>
                  {botText("BOT 归属待确认", "BOT association unconfirmed")}
                </Text>
              )}
              {memberSession ? (
                <BotRow
                  title={botText("关联 Workflow 实例", "Associated Workflow instance")}
                  subtitle={conversation.name + " · Group"}
                  onPress={() =>
                    router.push({
                      pathname: "/bot-chat/[conversationId]",
                      params: { conversationId },
                    })
                  }
                />
              ) : null}
              {runId ? (
                <BotRow
                  title={botText("关联 Workflow 实例", "Associated Workflow instance")}
                  subtitle={
                    runQuery.data?.name
                      ? [
                          runQuery.data.name,
                          runQuery.data.stages.find(
                            (stage) => stage.id === conversation?.workflow?.stageId,
                          )?.name,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : botText("实例归属待确认", "Instance details unavailable")
                  }
                  onPress={() =>
                    router.push({ pathname: "/workflow-run/[id]", params: { id: runId } })
                  }
                />
              ) : null}
              {!runId && !memberSession && workflowReadOnly ? (
                <Text style={styles.hint}>
                  {botText("实例归属待确认", "Instance association unconfirmed")}
                </Text>
              ) : null}
            </View>
          ) : null}
          {definitionQuery.isLoading || runtimeQuery.isLoading ? (
            <ActivityIndicator color={theme.powerBlue} />
          ) : null}
          {definitionQuery.error ? (
            <Pressable onPress={() => void definitionQuery.refetch()}>
              <Text style={styles.error}>
                {botError(definitionQuery.error)} · {botText("点击重试", "Tap to retry")}
              </Text>
            </Pressable>
          ) : null}
          {definition && botId ? (
            <>
              {!workflowReadOnly ? (
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>
                    {definition.definition.name}
                  </Text>
                </View>
              ) : null}
              {definition.status === "invalid" ? (
                <Text style={styles.error}>
                  {botText("Mac 上的定义文件无效：", "Definition file on Mac is invalid: ")}
                  {definition.error}
                </Text>
              ) : null}
              {!workflowReadOnly ? (
                <BotRow
                  title={botText("表单编辑", "Edit BOT settings")}
                  subtitle={botText(
                    "角色、模型和常用技能与插件",
                    "Role, model, preferred skills and plugins",
                  )}
                  onPress={() => router.push({ pathname: "/bot/[botId]/edit", params: { botId } })}
                  leading={<Icon name="controls" size={20} tintColor={theme.powerBlue} />}
                />
              ) : null}
              <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
                <View style={styles.cardHeading}>
                  <Text style={[styles.cardTitle, { color: theme.text }]}>
                    {botText("角色说明", "Role instructions")}
                  </Text>
                  {!workflowReadOnly ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        router.push({ pathname: "/bot/[botId]/definition", params: { botId } })
                      }
                    >
                      <Text style={[styles.link, { color: theme.powerBlue }]}>
                        {botText("编辑原文", "Edit source")}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                {definition.status === "invalid" ? (
                  <Text style={[styles.caption, { color: theme.textSecondary }]}>
                    {botText(
                      "定义文件无效，以下为当前保留的角色说明。",
                      "The definition file is invalid. Showing the retained role instructions.",
                    )}
                  </Text>
                ) : null}
                <BotRolePreview instructions={definition.definition.instructions} />
                <BotPreviewDisclosure
                  title={botText("定义文件与源码", "Definition file and source")}
                >
                  <Text selectable style={[styles.caption, { color: theme.textSecondary }]}>
                    {definition.path}
                  </Text>
                  <Text selectable style={[styles.source, { color: theme.text }]}>
                    {definition.content}
                  </Text>
                </BotPreviewDisclosure>
              </View>
              <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
                <Text style={[styles.cardTitle, { color: theme.text }]}>
                  {botText("常用能力", "Preferred capabilities")}
                </Text>
                <BotPreferredCapabilities
                  skills={definition.definition.preferredSkills}
                  plugins={definition.definition.preferredPlugins}
                  focused={focused}
                />
                <Text style={[styles.caption, { color: theme.textSecondary }]}>
                  {botText(
                    "这里选择常用能力；安装在 Mac 上的共享能力仍可按需调用。",
                    "These are preferred capabilities. Shared capabilities on Mac remain available when needed.",
                  )}
                </Text>
              </View>
              <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
                <Text style={[styles.cardTitle, { color: theme.text }]}>
                  {botText("当前生效配置", "Effective configuration")}
                </Text>
                {memberSession ? (
                  <>
                    <BotConfigurationRow
                      label={botText("模型", "Model")}
                      value={
                        conversation?.preferences.model ??
                        definition.definition.model ??
                        botText("默认模型", "Default model")
                      }
                    />
                    <BotConfigurationRow
                      label={botText("推理强度", "Reasoning effort")}
                      value={
                        conversation?.preferences.reasoningEffort ??
                        (conversation?.preferences.model &&
                        conversation.preferences.model !== definition.definition.model
                          ? undefined
                          : definition.definition.reasoningEffort)
                      }
                    />
                    <BotConfigurationRow
                      label={botText("运行权限", "Runtime access")}
                      value={
                        conversation?.preferences.runtimeMode ?? definition.definition.runtimeMode
                      }
                    />
                  </>
                ) : null}
                {frozenRole ? (
                  <>
                    <BotConfigurationRow
                      label={botText("工作流绑定模型", "Workflow-bound model")}
                      value={frozenRole.model ?? botText("默认模型", "Default model")}
                    />
                    <BotConfigurationRow
                      label={botText("工作流绑定推理强度", "Workflow-bound reasoning effort")}
                      value={frozenRole.reasoningEffort}
                    />
                    <BotConfigurationRow
                      label={botText("工作流绑定运行权限", "Workflow-bound runtime access")}
                      value={frozenRole.runtimeMode}
                    />
                  </>
                ) : null}
                {!memberSession && runtimeQuery.error ? (
                  <Pressable onPress={() => void runtimeQuery.refetch()}>
                    <Text style={styles.error}>{botError(runtimeQuery.error)}</Text>
                  </Pressable>
                ) : null}
                {runtime ? (
                  <>
                    <Text style={[styles.body, { color: theme.text }]}>
                      {runtime.runtimeState === "running"
                        ? botText("正在执行", "Running")
                        : runtime.runtimeState === "queued"
                          ? botText("等待执行", "Queued")
                          : botText("空闲", "Idle")}
                    </Text>
                    <BotConfigurationRow
                      label={botText("最近执行模型", "Last run model")}
                      value={
                        runtime.active?.resolvedModel ??
                        runtime.active?.requestedModel ??
                        botText("尚未执行", "No run yet")
                      }
                    />
                    <BotConfigurationRow
                      label={botText("推理强度", "Reasoning effort")}
                      value={runtime.active?.reasoningEffort}
                    />
                    <BotConfigurationRow
                      label={botText("运行档位", "Service tier")}
                      value={runtime.active?.serviceTier}
                    />
                    <BotConfigurationRow
                      label={botText("运行权限", "Runtime access")}
                      value={
                        runtime.active?.runtimeMode
                          ? {
                              default: botText("默认", "Default"),
                              "on-request": botText("按需批准", "Ask when needed"),
                              auto: botText("自动", "Automatic"),
                              "full-access": botText("完整访问", "Full access"),
                            }[runtime.active.runtimeMode]
                          : undefined
                      }
                    />
                    <BotConfigurationRow
                      label={botText("定义版本", "Definition revision")}
                      value={activeRevision?.slice(0, 12) ?? botText("尚未执行", "No run yet")}
                    />
                    {runtime.active?.instructions ? (
                      <BotPreviewDisclosure title={botText("实际执行角色", "Active role")}>
                        <BotRolePreview instructions={runtime.active.instructions} />
                      </BotPreviewDisclosure>
                    ) : null}
                    {runtime.active ? (
                      <BotPreviewDisclosure title={botText("实际常用能力", "Active capabilities")}>
                        <BotPreferredCapabilities
                          skills={runtime.active.preferredSkills ?? []}
                          plugins={runtime.active.preferredPlugins ?? []}
                          focused={focused}
                        />
                      </BotPreviewDisclosure>
                    ) : null}
                    {!workflowReadOnly &&
                    latestRevision &&
                    activeRevision &&
                    latestRevision !== activeRevision ? (
                      <Text style={[styles.notice, { color: theme.powerBlue }]}>
                        {botText(
                          "定义已更新，下次任务生效。",
                          "Definition updated; next task will use it.",
                        )}
                      </Text>
                    ) : null}
                    {definition?.status === "invalid" ? (
                      <Text style={[styles.error, { padding: 0 }]}>
                        {botText(
                          "Mac 定义文件无效，继续使用当前保留配置。修复文件后新配置才会生效。",
                          "The Mac definition file is invalid. The retained configuration remains in use until the file is fixed.",
                        )}
                      </Text>
                    ) : null}
                    {!workflowReadOnly &&
                    definition?.status === "valid" &&
                    nextRevision &&
                    nextRevision !== activeRevision ? (
                      <BotConfigurationRow
                        label={botText("下次版本", "Next revision")}
                        value={nextRevision.slice(0, 12)}
                      />
                    ) : null}
                    {!workflowReadOnly ? (
                      <BotConfigurationRow
                        label={botText("下次任务模型", "Next task model")}
                        value={runtime.next.requestedModel ?? botText("默认模型", "Default model")}
                      />
                    ) : null}
                    {hasSessionPreferences ? (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          disabled={updatingDefaults}
                          onPress={() => void restoreBotDefaults()}
                          style={styles.resetButton}
                        >
                          <Text style={[styles.link, { color: theme.powerBlue }]}>
                            {botText("恢复 BOT 默认设置", "Restore BOT defaults")}
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{
                            disabled: updatingDefaults || definition?.status !== "valid",
                          }}
                          disabled={updatingDefaults || definition?.status !== "valid"}
                          onPress={promoteSessionPreferences}
                          style={styles.resetButton}
                        >
                          <Text
                            style={[
                              styles.link,
                              {
                                color: theme.powerBlue,
                                opacity: definition?.status === "valid" ? 1 : 0.5,
                              },
                            ]}
                          >
                            {botText(
                              "将当前设置设为 BOT 默认",
                              "Set current settings as BOT defaults",
                            )}
                          </Text>
                        </Pressable>
                      </>
                    ) : null}
                    {!workflowReadOnly ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ disabled: !canReset || resetting }}
                        disabled={!canReset || resetting}
                        onPress={() => void resetContext()}
                        style={styles.resetButton}
                      >
                        <Text
                          style={[
                            styles.link,
                            { color: theme.powerBlue, opacity: canReset ? 1 : 0.5 },
                          ]}
                        >
                          {botText("重新开始执行上下文", "Restart execution context")}
                        </Text>
                      </Pressable>
                    ) : null}
                    <Text style={[styles.caption, { color: theme.textSecondary }]}>
                      {botText(
                        "保留 BOT 身份、聊天记录和记忆。",
                        "Keeps BOT identity, chat history and memories.",
                      )}
                    </Text>
                  </>
                ) : null}
              </View>
            </>
          ) : null}
        </ScrollView>
      )}
    </BotPage>
  );
}

const styles = StyleSheet.create((theme) => ({
  content: { gap: 14, paddingHorizontal: 16, paddingVertical: 18, paddingBottom: 48 },
  sectionHeader: { gap: 4, marginBottom: 2 },
  sectionTitle: { fontFamily: Fonts.sansBold, fontSize: 23 },
  caption: { fontSize: 12, lineHeight: 17 },
  card: { gap: 10, borderRadius: 14, padding: 14 },
  cardHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 16 },
  source: { fontFamily: Fonts.mono, fontSize: 11, lineHeight: 17 },
  body: { fontSize: 13, lineHeight: 19 },
  link: { fontFamily: Fonts.sansMedium, fontSize: 13 },
  notice: { fontFamily: Fonts.sansMedium, fontSize: 13 },
  resetButton: { alignSelf: "flex-start", paddingVertical: 8 },
  hint: { padding: 18, fontSize: 13, opacity: 0.7 },
  error: { color: theme.danger, fontSize: 13, lineHeight: 19, padding: 16 },
}));
