import { isChineseAppLocale } from "@/lib/app-locale";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { BotMessage } from "codex-relay/api-schema";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, View } from "react-native";
import { KeyboardGestureArea, KeyboardStickyView } from "react-native-keyboard-controller";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";

import { createAssistantMarkdownStyle } from "@/components/chat/assistant-markdown-presentation";
import { MessageList } from "@/components/chat/MessageList";
import { useMessageListController } from "@/components/chat/use-message-list-controller";
import { AppBottomSheet, SheetActionRow } from "@/components/ui/bottom-sheet";
import { groupMemberMessages, groupMemberReturnAction } from "./group-member-session";
import { workflowSessionReturn } from "./workflow-session-navigation";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { Fonts, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import {
  getBotConversation as rawGetBotConversation,
  getCodexRelayCacheIdentity,
  listBotMessages as rawListBotMessages,
  listBotSessionBindings as rawListBotSessionBindings,
  submitWorkflowCollaboration as rawSubmitWorkflowCollaboration,
  uploadWorkflowCollaborationMaterial as rawUploadWorkflowCollaborationMaterial,
  createUuidV4,
  listBotsIncludingArchived as rawListBots,
  stopBotConversation as rawStopBotConversation,
  sendWorkflowSupplement as rawSendWorkflowSupplement,
} from "@/lib/codex-relay-api";
import { mergeBotMessagePages } from "./bot-compose";
import { BotComposer } from "./BotComposer";
import { BotMessageRow } from "./BotMessageRow";
import { BotDirectComposer } from "./BotDirectComposer";
import { WorkflowSupplementComposer } from "./WorkflowSupplementComposer";
import { pickManualUpload } from "@/components/workflow/manual-upload-picker";
import { BotDirectMessageRow } from "./BotDirectMessageRow";
import { useBotMessageHistory } from "./use-bot-message-history";

const zh = isChineseAppLocale;
const tr = (cn: string, en: string) => (zh ? cn : en);
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : tr("操作失败", "Operation failed");

const buildBotRows = (messages: BotMessage[]) => messages;
const botRowKey = (message: BotMessage) => message.id;
const isUserBotRow = (message: BotMessage) => message.sender === "user";
function latestUserMessageId(messages: BotMessage[]) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].sender === "user") return messages[index].id;
  }
  return "no-user";
}

export function BotChatScreen({
  conversationId,
  messageId,
  memberBotId,
  memberThreadId,
  fromGroup = false,
  fromWorkflowRunId,
  embedded = false,
  onBack,
}: {
  conversationId: string;
  messageId?: string;
  memberBotId?: string;
  memberThreadId?: string;
  fromGroup?: boolean;
  fromWorkflowRunId?: string;
  embedded?: boolean;
  onBack?: () => void;
}) {
  const {
    getBotConversation,
    listBotMessages,
    listBots,
    stopBotConversation,
    listBotSessionBindings,
    sendWorkflowSupplement,
    submitWorkflowCollaboration,
    uploadWorkflowCollaborationMaterial,
  } = useComputerOperations({
    getBotConversation: rawGetBotConversation,
    listBotMessages: rawListBotMessages,
    listBots: rawListBots,
    stopBotConversation: rawStopBotConversation,
    listBotSessionBindings: rawListBotSessionBindings,
    sendWorkflowSupplement: rawSendWorkflowSupplement,
    submitWorkflowCollaboration: rawSubmitWorkflowCollaboration,
    uploadWorkflowCollaborationMaterial: rawUploadWorkflowCollaborationMaterial,
  });

  const queryClient = useQueryClient();
  const theme = useTheme();
  const accent = theme.accent;
  const insets = useSafeAreaInsets();
  const serverUrl = getCodexRelayCacheIdentity();
  const [stopping, setStopping] = useState(false);
  const [focused, setFocused] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);

  const conversationQuery = useQuery({
    queryKey: ["bot-conversation", serverUrl, conversationId],
    queryFn: () => getBotConversation(conversationId),
    refetchInterval: (query) => (focused && query.state.data?.workflow ? 1500 : false),
  });
  const botsQuery = useQuery({
    queryKey: ["bots", serverUrl, "including-archived"],
    queryFn: listBots,
    refetchInterval: focused && conversationQuery.data?.kind === "direct" ? 4000 : false,
  });
  const messagesQuery = useQuery({
    queryKey: ["bot-messages", serverUrl, conversationId],
    queryFn: () => listBotMessages(conversationId),
    refetchInterval: (query) =>
      query.state.data?.messages.some((message) => message.status === "running") ? 1500 : false,
  });
  const timelineKey = `${serverUrl}:${conversationId}:${memberThreadId ?? ""}`;
  const { olderMessages, hasOlder, loadEarlier } = useBotMessageHistory(
    timelineKey,
    conversationId,
    messagesQuery.data,
  );

  const conversation = conversationQuery.data;
  const bots = botsQuery.data ?? [];
  const directBot =
    conversation?.kind === "direct" ? bots.find((bot) => bot.id === conversation.botId) : undefined;
  const member =
    conversation?.kind === "group" && memberBotId
      ? bots.find((b) => b.id === memberBotId)
      : undefined;
  const memberView = conversation?.kind === "group" && !!memberBotId;
  const messages = useMemo(() => {
    const all = mergeBotMessagePages(messagesQuery.data?.messages ?? [], olderMessages);
    if (!memberView) return all;
    return memberBotId && memberThreadId
      ? groupMemberMessages(all, memberBotId, memberThreadId)
      : [];
  }, [messagesQuery.data?.messages, olderMessages, memberView, memberBotId, memberThreadId]);
  const bindings = useQuery({
    queryKey: ["session-bindings", serverUrl],
    queryFn: listBotSessionBindings,
    enabled: membersOpen || memberView,
    refetchInterval: membersOpen || memberView ? 3000 : false,
  });
  const memberWorkspace = memberView
    ? ([...messages]
        .reverse()
        .find((m) => m.runtime?.threadId === memberThreadId && m.runtime?.workspacePath)?.runtime
        ?.workspacePath ??
      bindings.data?.find(
        (b) => b.threadId === memberThreadId && b.conversationId === conversationId,
      )?.workspacePath)
    : undefined;
  const hasRunning = messages.some((message) => message.status === "running");
  const controller = useMessageListController<BotMessage, BotMessage>({
    timelineKey,
    messages,
    buildRows: buildBotRows,
    keyExtractor: botRowKey,
    isUserRow: isUserBotRow,
    isLoading: messagesQuery.isPending,
    hasEarlierMessages: hasOlder,
    onLoadEarlierMessages: loadEarlier,
    isRunning: hasRunning,
    followTrigger: `${latestUserMessageId(messages)}:${hasRunning}`,
    sourceKey: messageId,
  });
  const activeReplyId = messages.find(
    (message) => message.sender === "bot" && message.status === "running",
  )?.id;
  const markdownStyle = useMemo(
    () =>
      createAssistantMarkdownStyle(theme, {
        mono: Fonts.mono,
        monoMedium: Fonts.monoMedium,
        sans: Fonts.sans,
        sansMedium: Fonts.sansMedium,
        sansSemiBold: Fonts.sansSemiBold,
      }),
    [theme],
  );

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void queryClient.invalidateQueries({ queryKey: ["bots", serverUrl] });
      void queryClient.invalidateQueries({
        queryKey: ["bot-conversation", serverUrl, conversationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["bot-conversation-runtime", serverUrl, conversationId],
      });
      void queryClient.invalidateQueries({ queryKey: ["bot-messages", serverUrl, conversationId] });
      return () => setFocused(false);
    }, [queryClient, serverUrl, conversationId]),
  );

  async function refreshMessagesAfterSend() {
    await queryClient.invalidateQueries({ queryKey: ["bot-messages", serverUrl, conversationId] });
    void queryClient.invalidateQueries({ queryKey: ["bot-conversations", serverUrl] });
  }

  function openGroupSettings() {
    router.push({
      pathname: "/bot-preview/[conversationId]",
      params: {
        conversationId,
        ...(memberView && memberBotId && memberThreadId ? { memberBotId, memberThreadId } : {}),
      },
    });
  }

  async function stopReply() {
    if (stopping) return;
    setStopping(true);
    try {
      await stopBotConversation(conversationId);
      await queryClient.invalidateQueries({
        queryKey: ["bot-messages", serverUrl, conversationId],
      });
    } catch (error) {
      Alert.alert(tr("无法停止回复", "Couldn’t stop reply"), errorText(error));
    } finally {
      setStopping(false);
    }
  }

  // Browser layout does not use native keyboard gesture/sticky wrappers.
  const plainLayout = embedded || Platform.OS === "web";
  const Screen = plainLayout ? View : SafeAreaView;
  const Content = plainLayout ? View : KeyboardGestureArea;
  const Composer = plainLayout ? View : KeyboardStickyView;
  return (
    <Screen
      {...(plainLayout ? {} : { edges: ["top", "left", "right"] as const })}
      style={[
        styles.screen,
        { paddingBottom: Math.max(Spacing.one, insets.bottom - Spacing.four) },
        Platform.OS === "web" && { flex: 1, minHeight: 0, overflow: "hidden" },
      ]}
    >
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("返回", "Back")}
          onPress={onBack ?? (() => router.back())}
          style={styles.headerButton}
        >
          <Icon name="back" size={22} tintColor={accent} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityHint={
            conversation?.kind === "direct" || (memberView && member)
              ? tr("打开 BOT 资料", "Opens BOT profile")
              : undefined
          }
          disabled={!conversation}
          onPress={() => {
            if (memberView && member)
              router.push({ pathname: "/bot/[botId]", params: { botId: member.id } });
            else if (conversation?.kind === "group") openGroupSettings();
            else if (conversation?.botId)
              router.push({ pathname: "/bot/[botId]", params: { botId: conversation.botId } });
          }}
          style={styles.headerCopy}
        >
          <View style={styles.headerTitleRow}>
            <Text numberOfLines={1} style={styles.headerTitle}>
              {memberView
                ? (member?.name ?? tr("成员会话", "Member session"))
                : (directBot?.name ?? conversation?.name ?? tr("聊天", "Chat"))}
            </Text>
            {(conversation?.kind === "direct" && conversation.botId) || (memberView && member) ? (
              <Icon name="chevronRight" size={14} tintColor={accent} />
            ) : null}
          </View>
          <Text numberOfLines={1} style={styles.headerSubtitle}>
            {conversation?.kind === "group"
              ? memberView
                ? `${conversation.name} · ${memberWorkspace ?? tr("执行目录待确认", "Execution cwd unconfirmed")}`
                : `${conversation.botIds.length} BOT · ${conversation.workspacePath}`
              : (conversation?.workspacePath ?? tr("BOT 私聊", "Private BOT chat"))}
          </Text>
        </Pressable>
        {conversation?.kind === "group" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr("群设置", "Group settings")}
            onPress={openGroupSettings}
            style={styles.headerButton}
          >
            <Icon name="controls" size={21} tintColor={accent} />
          </Pressable>
        ) : conversation?.kind === "direct" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr("BOT 定义与工作区预览", "BOT definition and workspace preview")}
            onPress={() =>
              router.push({
                pathname: "/bot-preview/[conversationId]",
                params: { conversationId },
              })
            }
            style={styles.headerButton}
          >
            <Icon name="preview" size={21} tintColor={accent} />
          </Pressable>
        ) : (
          <View style={styles.headerButton} />
        )}
      </View>

      {conversation?.kind === "group" && !memberView ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("成员会话", "Member sessions")}
          onPress={() => setMembersOpen(true)}
          style={{ padding: 8, alignItems: "center" }}
        >
          <Text style={{ color: theme.accent, fontSize: 13 }}>
            {tr("成员会话", "Member sessions")}
          </Text>
        </Pressable>
      ) : null}
      <AppBottomSheet
        visible={membersOpen}
        onClose={() => setMembersOpen(false)}
        title={tr("成员会话", "Member sessions")}
      >
        {(bindings.data ?? [])
          .filter((b) => b.conversationId === conversationId && b.kind === "group" && b.threadId)
          .map((b) => (
            <SheetActionRow
              key={b.threadId!}
              title={b.botName}
              subtitle={b.workspacePath}
              accessibilityLabel={b.botName}
              icon="agentAsterisk"
              onPress={() => {
                setMembersOpen(false);
                router.push({
                  pathname: "/bot-chat/[conversationId]",
                  params: {
                    conversationId,
                    memberBotId: b.botId,
                    memberThreadId: b.threadId!,
                    fromGroup: "1",
                  },
                });
              }}
            />
          ))}
        {bindings.isLoading ? <ActivityIndicator color={accent} /> : null}
        {bindings.error ? (
          <Text onPress={() => void bindings.refetch()}>{errorText(bindings.error)}</Text>
        ) : null}
      </AppBottomSheet>
      <Content
        {...(plainLayout ? {} : { interpolator: "ios" as const })}
        style={[
          styles.content,
          plainLayout && { flex: 1, minHeight: 0 },
          Platform.OS === "web" && { overflow: "hidden" },
        ]}
      >
        {conversationQuery.error ? (
          <Text style={styles.error}>{errorText(conversationQuery.error)}</Text>
        ) : null}
        <MessageList
          controller={controller}
          renderItem={({ item }) =>
            conversation?.kind === "direct" || item.sender === "user" ? (
              <BotDirectMessageRow
                message={item}
                isActiveReply={item.id === activeReplyId}
                isSource={item.id === messageId}
                onOpenMarkdownAttachment={(target) =>
                  router.push({
                    pathname: "/bot-preview/[conversationId]",
                    params: { conversationId, filePath: target.path },
                  })
                }
              />
            ) : (
              <BotMessageRow
                message={item}
                bot={bots.find((bot) => bot.id === item.botId)}
                markdownStyle={markdownStyle}
                isActiveReply={item.id === activeReplyId}
                isSource={item.id === messageId}
              />
            )
          }
          contentContainerStyle={styles.timeline}
          ListEmptyComponent={
            messagesQuery.isLoading ? (
              <ActivityIndicator color={accent} />
            ) : (
              <Text style={styles.empty}>
                {tr("发送消息，开始对话。", "Send a message to begin.")}
              </Text>
            )
          }
        />
        <Composer style={Platform.OS === "web" ? { flexShrink: 0 } : undefined}>
          {messagesQuery.error ? (
            <Pressable onPress={() => void messagesQuery.refetch()}>
              <Text style={styles.error}>
                {errorText(messagesQuery.error)} · {tr("点击重试", "Tap to retry")}
              </Text>
            </Pressable>
          ) : null}
          {messageId &&
          (controller.sourceStatus === "looking" || controller.sourceStatus === "unavailable") ? (
            <Text style={styles.sourceNotice}>
              {controller.sourceStatus === "looking"
                ? tr("正在查找来源消息…", "Finding source message…")
                : tr("找不到这条来源消息", "Source message is unavailable")}
            </Text>
          ) : null}
          {hasRunning && !memberView && !conversation?.workflow ? (
            <View style={styles.progressRow}>
              <Text style={styles.progressHint}>
                {tr("BOT 正在依次回复", "BOTs are responding in order")}
              </Text>
              <Pressable
                accessibilityRole="button"
                disabled={stopping}
                onPress={() => void stopReply()}
              >
                <Text style={styles.stopText}>
                  {stopping ? tr("停止中…", "Stopping…") : tr("停止", "Stop")}
                </Text>
              </Pressable>
            </View>
          ) : null}
          {conversation?.kind === "direct" ? (
            conversation.workflow ? (
              <View>
                {conversation.workflow.collaborationTurnId && directBot ? (
                  <>
                    <BotDirectComposer
                      key={conversationId + ":collaboration"}
                      conversation={conversation}
                      bot={directBot}
                      isFocused={focused}
                      hasRunning={hasRunning}
                      workflowLocked
                      onCancel={() => undefined}
                      onSent={async () => {
                        await Promise.all([messagesQuery.refetch(), conversationQuery.refetch()]);
                      }}
                    />
                    <Pressable
                      accessibilityRole="button"
                      style={styles.loadMore}
                      onPress={() => {
                        const workflow = conversation.workflow!;
                        const turnId = workflow.collaborationTurnId;
                        if (!turnId) return;
                        void pickManualUpload()
                          .then(async (upload) => {
                            if (!upload) return;
                            await uploadWorkflowCollaborationMaterial(workflow.attemptId, {
                              conversationId,
                              expectedTurnId: turnId,
                              requestId: createUuidV4(),
                              upload,
                            });
                            await Promise.all([
                              messagesQuery.refetch(),
                              conversationQuery.refetch(),
                            ]);
                          })
                          .catch((error) =>
                            Alert.alert(
                              tr("资料上传失败", "Material upload failed"),
                              errorText(error),
                            ),
                          );
                      }}
                    >
                      <Text style={styles.empty}>
                        {tr(
                          "上传资料并发送给 BOT（≤4 MiB）",
                          "Upload material & send to BOT (≤4 MiB)",
                        )}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      style={styles.loadMore}
                      onPress={() => {
                        const workflow = conversation.workflow!;
                        if (!workflow.collaborationTurnId) return;
                        const title = tr("提交阶段验收？", "Submit stage for review?");
                        const message = tr(
                          "提交当前结果和声明成果文件，之后进入模板规定的门禁。",
                          "Submit the current result and declared files to the configured gates.",
                        );
                        const submit = () =>
                          void submitWorkflowCollaboration(workflow.attemptId, {
                            conversationId,
                            expectedTurnId: workflow.collaborationTurnId!,
                          })
                            .then(() => conversationQuery.refetch())
                            .catch((error) => {
                              const failure = tr("提交失败", "Submission failed");
                              if (Platform.OS === "web")
                                globalThis.alert(failure + "\n" + errorText(error));
                              else Alert.alert(failure, errorText(error));
                            });
                        // React Native Web's Alert.alert does not invoke native action callbacks.
                        if (Platform.OS === "web") {
                          if (globalThis.confirm(title + "\n" + message)) submit();
                        } else {
                          Alert.alert(title, message, [
                            { text: tr("取消", "Cancel"), style: "cancel" },
                            { text: tr("提交", "Submit"), onPress: submit },
                          ]);
                        }
                      }}
                    >
                      <Text style={styles.empty}>
                        {tr("提交阶段验收", "Submit stage for review")}
                      </Text>
                    </Pressable>
                  </>
                ) : (
                  <WorkflowSupplementComposer
                    key={conversationId + ":" + conversation.workflow.attemptId}
                    conversationId={conversationId}
                    attemptId={conversation.workflow.attemptId}
                    turnId={conversation.workflow.supplementTurnId}
                    send={sendWorkflowSupplement}
                    onSent={async () => {
                      await Promise.all([messagesQuery.refetch(), conversationQuery.refetch()]);
                    }}
                  />
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tr(
                    "Workflow 会话 · 返回实例操作",
                    "Workflow session · return to instance",
                  )}
                  onPress={() => {
                    const navigation = workflowSessionReturn(
                      conversation.workflow!,
                      fromWorkflowRunId,
                      router.canGoBack(),
                    );
                    if (navigation.action === "back") router.back();
                    else router.replace(navigation.href);
                  }}
                  style={styles.loadMore}
                >
                  <Text style={styles.empty}>
                    {tr("Workflow 会话 · 返回实例操作", "Workflow session · return to instance")}
                  </Text>
                </Pressable>
              </View>
            ) : directBot?.archivedAt ? (
              <Text style={styles.empty}>
                {tr("BOT 已归档，历史会话只读。", "BOT archived. History is read-only.")}
              </Text>
            ) : directBot ? (
              <BotDirectComposer
                key={`${serverUrl}:${conversationId}`}
                conversation={conversation}
                bot={directBot}
                isFocused={focused}
                hasRunning={hasRunning}
                onCancel={() => void stopReply()}
                onSent={refreshMessagesAfterSend}
              />
            ) : (
              <Pressable onPress={() => void botsQuery.refetch()} style={styles.loadMore}>
                <Text style={botsQuery.error ? styles.error : styles.empty}>
                  {botsQuery.error
                    ? `${errorText(botsQuery.error)} · ${tr("点击重试", "Tap to retry")}`
                    : botsQuery.isPending
                      ? tr("正在加载 BOT…", "Loading BOT…")
                      : tr("BOT 不可用", "BOT is unavailable")}
                </Text>
              </Pressable>
            )
          ) : conversation?.kind === "group" && memberView ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr(
                "成员会话 · 返回群聊发送消息",
                "Member session · Return to group to send",
              )}
              style={styles.loadMore}
              onPress={() => {
                if (groupMemberReturnAction(fromGroup, router.canGoBack()) === "back")
                  router.back();
                else
                  router.replace({
                    pathname: "/bot-chat/[conversationId]",
                    params: { conversationId },
                  });
              }}
            >
              <Text style={styles.empty}>
                {tr("成员会话 · 返回群聊发送消息", "Member session · Return to group to send")}
              </Text>
            </Pressable>
          ) : conversation?.kind === "group" ? (
            <BotComposer
              key={`${serverUrl}:${conversationId}`}
              conversation={conversation}
              bots={bots.filter((bot) => !bot.archivedAt)}
              hasRunning={hasRunning}
              onCancel={() => void stopReply()}
              onSent={refreshMessagesAfterSend}
            />
          ) : null}
        </Composer>
      </Content>
    </Screen>
  );
}

const styles = StyleSheet.create((theme) => ({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { flex: 1 },
  header: {
    alignItems: "center",
    flexDirection: "row",
    minHeight: 62,
    borderBottomColor: theme.backgroundElement,
    borderBottomWidth: 1,
    paddingHorizontal: 8,
  },
  headerButton: { alignItems: "center", justifyContent: "center", width: 44, height: 44 },
  headerCopy: { flex: 1, minWidth: 0, alignItems: "center" },
  headerTitleRow: { maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 4 },
  headerTitle: { color: theme.text, flexShrink: 1, fontWeight: "700", fontSize: 17 },
  headerSubtitle: { color: theme.textSecondary, fontSize: 11, marginTop: 3 },
  timeline: { paddingHorizontal: 15, paddingTop: 12, paddingBottom: 16, flexGrow: 1 },
  sourceNotice: { color: theme.accent, fontSize: 12, textAlign: "center", paddingVertical: 6 },
  progressRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 5,
  },
  progressHint: { color: theme.textSecondary, fontSize: 11 },
  stopText: { color: theme.danger, fontSize: 12, fontWeight: "700" },
  disabled: { opacity: 0.45 },
  loadMore: { alignItems: "center", paddingVertical: 8 },
  error: { color: theme.danger, fontSize: 13, textAlign: "center", padding: 10 },
  empty: { color: theme.textSecondary, fontSize: 13, textAlign: "center", marginTop: 30 },
}));
