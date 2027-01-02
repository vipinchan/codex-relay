import { buildBotRows } from "./bot-timeline";
import type { InputAnswerKind, BotMessage } from "codex-relay/api-schema";
import { isChineseAppLocale } from "@/lib/app-locale";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useDesktopPaneRouter } from "@/components/chat/desktop-pane-router";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  View,
  useWindowDimensions,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { ChatShellHeader } from "@/components/chat/ChatShellHeader";
import { BoundWorkspacePreview } from "./BoundWorkspacePreview";
import { resolveBoundWorkspace } from "./bound-session-preview";
import { botPreviewMarkdownPath } from "./bot-preview-path";
import { KeyboardGestureArea, KeyboardStickyView } from "react-native-keyboard-controller";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";

import { createAssistantMarkdownStyle } from "@/components/chat/assistant-markdown-presentation";
import { MessageList } from "@/components/chat/MessageList";
import { useMessageListController } from "@/components/chat/use-message-list-controller";
import { groupMemberMessages, groupMemberAvatarRoute } from "./group-member-session";
import { workflowSessionReturn } from "./workflow-session-navigation";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { Fonts, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import {
  getWorkflowRun as rawGetWorkflowRun,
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
  resolveApproval as rawResolveApproval,
} from "@/lib/codex-relay-api";
import { mergeBotMessagePages } from "./bot-compose";
import { BotComposer } from "./BotComposer";
import { InputRequestSheet } from "@/components/chat/InputRequestSheet";
import { pendingBotInputRequest } from "./bot-input-request";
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
  fromWorkflowRunId,
  embedded = false,
  initialPreview = false,
  onBack,
}: {
  conversationId: string;
  messageId?: string;
  memberBotId?: string;
  memberThreadId?: string;
  fromGroup?: boolean;
  fromWorkflowRunId?: string;
  embedded?: boolean;
  initialPreview?: boolean;
  onBack?: () => void;
}) {
  const router = useDesktopPaneRouter();
  const {
    getBotConversation,
    getWorkflowRun,
    listBotMessages,
    listBots,
    stopBotConversation,
    listBotSessionBindings,
    sendWorkflowSupplement,
    submitWorkflowCollaboration,
    uploadWorkflowCollaborationMaterial,
    resolveApproval,
  } = useComputerOperations({
    getBotConversation: rawGetBotConversation,
    getWorkflowRun: rawGetWorkflowRun,
    listBotMessages: rawListBotMessages,
    listBots: rawListBots,
    stopBotConversation: rawStopBotConversation,
    listBotSessionBindings: rawListBotSessionBindings,
    sendWorkflowSupplement: rawSendWorkflowSupplement,
    submitWorkflowCollaboration: rawSubmitWorkflowCollaboration,
    uploadWorkflowCollaborationMaterial: rawUploadWorkflowCollaborationMaterial,
    resolveApproval: rawResolveApproval,
  });

  const queryClient = useQueryClient();
  const theme = useTheme();
  const accent = theme.accent;
  const insets = useSafeAreaInsets();
  const serverUrl = getCodexRelayCacheIdentity();
  const [stopping, setStopping] = useState(false);
  const [uploadingMaterial, setUploadingMaterial] = useState(false);
  const uploadingMaterialRef = useRef(false);
  const [taskDisclosure, setTaskDisclosure] = useState<{ id: string; expanded: boolean }>();
  const taskIsExpanded = (id: string) =>
    taskDisclosure?.id === id ? taskDisclosure.expanded : id === messageId;
  const [focused, setFocused] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(initialPreview);
  const [markdownPath, setMarkdownPath] = useState<string>();
  const { width } = useWindowDimensions();
  const [layoutWidth, setLayoutWidth] = useState(width);
  const [previewWidth, setPreviewWidth] = useState(420);
  const resizeStart = useRef(420);
  const widePreview = layoutWidth >= 800;
  const clampedPreviewWidth = Math.max(320, Math.min(previewWidth, layoutWidth - 420));
  const resizeGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .onBegin(() => {
          resizeStart.current = clampedPreviewWidth;
        })
        .onUpdate((event) =>
          setPreviewWidth(
            Math.max(320, Math.min(layoutWidth - 420, resizeStart.current - event.translationX)),
          ),
        ),
    [clampedPreviewWidth, layoutWidth],
  );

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
      query.state.data?.messages.some((message) => message.status === "running")
        ? 1500
        : focused &&
            (conversationQuery.data?.kind === "group" || !!conversationQuery.data?.workflow)
          ? 3000
          : false,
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
    enabled: memberView,
    refetchInterval: memberView ? 3000 : false,
  });
  const memberWorkspace = memberView
    ? resolveBoundWorkspace(conversation, bindings.data ?? [], memberBotId, memberThreadId)
    : undefined;
  const workspacePath = memberView
    ? memberWorkspace
    : conversation?.kind === "direct"
      ? conversation.workspacePath
      : undefined;
  const workflow = conversation?.workflow;
  const workflowRun = useQuery({
    queryKey: ["workflow-run", serverUrl, workflow?.runId],
    queryFn: () => getWorkflowRun(workflow!.runId),
    enabled: !!workflow?.runId,
    refetchInterval: (query) =>
      focused &&
      workflow?.runId &&
      !["completed", "cancelled"].includes(query.state.data?.state ?? "")
        ? 1500
        : false,
  });
  const boundStage = workflowRun.data?.stages.find((stage) => stage.id === workflow?.stageId);
  const nodeState = boundStage?.state;
  const frozenRole = directBot
    ? ([boundStage?.producerConfig, boundStage?.reviewerConfig].find(
        (role) => role?.id === directBot.id,
      ) ?? undefined)
    : undefined;
  const stateLabels: Record<string, string> = {
    pending: "待启动",
    running: "执行中",
    waiting_collaboration: "待协作",
    waiting_review: "待验收",
    reviewing: "评审中",
    accepted: "已通过",
    rejected: "已驳回",
    blocked: "已阻塞",
    failed: "失败",
    cancelled: "已取消",
    waiting_manual: "待人工",
    waiting_script: "待脚本批准",
  };
  const stateLabel = nodeState
    ? zh
      ? (stateLabels[nodeState] ?? nodeState)
      : nodeState
    : undefined;
  const openWorkspacePreview = (path?: string) => {
    if (!workspacePath) return;
    setMarkdownPath(path);
    setPreviewOpen(true);
  };
  const hasRunning = messages.some((message) => message.status === "running");
  const pendingInput = pendingBotInputRequest(messages);
  const [answeredInputId, setAnsweredInputId] = useState<string>();
  const activeInput = pendingInput?.id !== answeredInputId ? pendingInput : undefined;
  const respondInput = async (
    decision: "approve" | "cancel",
    answers?: string[][],
    answerKinds?: InputAnswerKind[],
  ) => {
    if (!activeInput) return false;
    try {
      await resolveApproval(activeInput.id, {
        decision,
        ...(answers
          ? { answerGroups: answers, answerKinds, answers: answers.map((group) => group[0] ?? "") }
          : {}),
      });
      setAnsweredInputId(activeInput.id);
      await Promise.all([messagesQuery.refetch(), conversationQuery.refetch()]);
      return true;
    } catch (error) {
      Alert.alert(tr("回答失败", "Answer failed"), errorText(error));
      void messagesQuery.refetch();
      return false;
    }
  };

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

  async function attachWorkflowMaterial() {
    if (!workflow?.collaborationTurnId || uploadingMaterialRef.current) return;
    uploadingMaterialRef.current = true;
    setUploadingMaterial(true);
    try {
      const upload = await pickManualUpload();
      if (!upload) return;
      await uploadWorkflowCollaborationMaterial(workflow.attemptId, {
        conversationId,
        expectedTurnId: workflow.collaborationTurnId,
        requestId: createUuidV4(),
        upload,
      });
      await Promise.all([messagesQuery.refetch(), conversationQuery.refetch()]);
    } catch (error) {
      Alert.alert(tr("资料上传失败", "Material upload failed"), errorText(error));
    } finally {
      uploadingMaterialRef.current = false;
      setUploadingMaterial(false);
    }
  }
  async function stopReply() {
    if (stopping) return;
    setStopping(true);
    try {
      await stopBotConversation(
        conversationId,
        memberView && memberBotId && memberThreadId
          ? { botId: memberBotId, threadId: memberThreadId }
          : undefined,
      );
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
      <View
        style={{ flex: 1, minHeight: 0, flexDirection: widePreview ? "row" : "column" }}
        onLayout={(event) => setLayoutWidth(event.nativeEvent.layout.width)}
      >
        <View
          style={{
            flex: 1,
            minHeight: 0,
            minWidth: 0,
            display: previewOpen && !!workspacePath && !widePreview ? "none" : "flex",
          }}
        >
          <ChatShellHeader
            leadingAction={{
              label: tr("返回", "Back"),
              icon: "back",
              onPress:
                onBack ??
                (() => {
                  if (workflow && !router.canGoBack()) {
                    const navigation = workflowSessionReturn(workflow, fromWorkflowRunId, false);
                    if (navigation.action === "replace") router.replace(navigation.href);
                  } else router.back();
                }),
            }}
            title={
              memberView
                ? (member?.name ?? tr("成员会话", "Member session"))
                : (directBot?.name ?? conversation?.name ?? tr("聊天", "Chat"))
            }
            subtitle={
              workspacePath ??
              (conversation?.kind === "group" && !memberView
                ? `${conversation.botIds.length} BOT · ${conversation.workspacePath}`
                : tr("执行目录待确认", "Workspace unconfirmed"))
            }
            titleActionLabel={
              memberView || conversation?.kind === "direct"
                ? tr("会话配置", "Session settings")
                : tr("群设置", "Group settings")
            }
            onTitlePress={conversation ? openGroupSettings : undefined}
            trailingActions={
              conversation?.kind === "group" && !memberView
                ? [
                    {
                      label: tr("群设置", "Group settings"),
                      icon: "controls",
                      onPress: openGroupSettings,
                    },
                  ]
                : [
                    {
                      label: tr("刷新会话", "Refresh conversation"),
                      icon: "refresh",
                      onPress: () => {
                        void Promise.all([
                          messagesQuery.refetch(),
                          conversationQuery.refetch(),
                          bindings.refetch(),
                        ]);
                      },
                    },
                    {
                      label: tr("工作区预览", "Workspace preview"),
                      icon: previewOpen ? "previewHide" : "preview",
                      disabled: !workspacePath,
                      onPress: () => (previewOpen ? setPreviewOpen(false) : openWorkspacePreview()),
                    },
                  ]
            }
          />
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
              extraData={taskDisclosure ?? messageId}
              renderItem={({ item }) =>
                workflow && item.sender === "user" && item.seq === 1 ? (
                  <View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        taskIsExpanded(item.id)
                          ? tr("折叠节点任务", "Collapse stage task")
                          : tr("展开节点任务", "Expand stage task")
                      }
                      accessibilityState={{ expanded: taskIsExpanded(item.id) }}
                      onPress={() =>
                        setTaskDisclosure((value) => ({
                          id: item.id,
                          expanded: !(value?.id === item.id
                            ? value.expanded
                            : item.id === messageId),
                        }))
                      }
                      style={{
                        margin: 12,
                        padding: 12,
                        borderRadius: 10,
                        backgroundColor: theme.backgroundElement,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Icon
                        name={taskIsExpanded(item.id) ? "expand" : "chevronRight"}
                        size={16}
                        tintColor={theme.textSecondary}
                      />
                      <Text style={{ flex: 1, fontWeight: "600" }}>
                        {tr("节点任务 · 完整指令", "Stage task · Full instruction")}
                      </Text>
                    </Pressable>
                    {taskIsExpanded(item.id) ? (
                      <BotDirectMessageRow
                        message={item}
                        isSource={item.id === messageId}
                        isActiveReply={false}
                        onOpenMarkdownAttachment={(target) => {
                          const path = botPreviewMarkdownPath(target.path, workspacePath);
                          if (path && workspacePath) openWorkspacePreview(path);
                        }}
                      />
                    ) : null}
                  </View>
                ) : conversation?.kind === "direct" || memberView || item.sender === "user" ? (
                  <BotDirectMessageRow
                    message={item}
                    isActiveReply={item.id === activeReplyId}
                    isSource={item.id === messageId}
                    onOpenMarkdownAttachment={(target) => {
                      const path = botPreviewMarkdownPath(target.path, workspacePath);
                      if (path && workspacePath) openWorkspacePreview(path);
                      else if (conversation?.kind === "group" && !memberView)
                        router.push({
                          pathname: "/bot-preview/[conversationId]",
                          params: { conversationId, filePath: target.path },
                        });
                    }}
                  />
                ) : (
                  <BotMessageRow
                    message={item}
                    bot={bots.find((bot) => bot.id === item.botId)}
                    markdownStyle={markdownStyle}
                    onOpenMember={
                      groupMemberAvatarRoute(item)
                        ? () => {
                            const route = groupMemberAvatarRoute(item);
                            if (route) router.push(route);
                          }
                        : undefined
                    }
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
              (controller.sourceStatus === "looking" ||
                controller.sourceStatus === "unavailable") ? (
                <Text style={styles.sourceNotice}>
                  {controller.sourceStatus === "looking"
                    ? tr("正在查找来源消息…", "Finding source message…")
                    : tr("找不到这条来源消息", "Source message is unavailable")}
                </Text>
              ) : null}
              {hasRunning && !memberView && !conversation?.workflow ? (
                <View style={styles.progressRow}>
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
              {activeInput ? (
                <View>
                  <InputRequestSheet
                    key={activeInput.id}
                    questions={activeInput.questions}
                    autoOpen
                    onSubmit={(answers, kinds) => respondInput("approve", answers, kinds)}
                    onSkip={() => respondInput("cancel")}
                  />
                </View>
              ) : conversation?.kind === "direct" ? (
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
                          frozenRole={frozenRole}
                          onAttachFile={attachWorkflowMaterial}
                          uploadingFile={uploadingMaterial}
                          onCancel={() => undefined}
                          onSent={async () => {
                            await Promise.all([
                              messagesQuery.refetch(),
                              conversationQuery.refetch(),
                            ]);
                          }}
                        />
                        {!!boundStage?.pendingQuestions?.length && (
                          <View style={{ padding: 10, gap: 4 }}>
                            <Text style={styles.empty}>
                              {tr(
                                "仍有待确认事项，请在原会话继续沟通后确认。",
                                "A decision is still open. Continue the conversation and confirm it.",
                              )}
                            </Text>
                            {boundStage.pendingQuestions.map((q, i) => (
                              <Text key={i}>{q}</Text>
                            ))}
                          </View>
                        )}
                        <Pressable
                          accessibilityRole="button"
                          disabled={!!boundStage?.pendingQuestions?.length}
                          accessibilityState={{ disabled: !!boundStage?.pendingQuestions?.length }}
                          style={[
                            styles.loadMore,
                            !!boundStage?.pendingQuestions?.length && { opacity: 0.4 },
                          ]}
                          onPress={() => {
                            const workflow = conversation.workflow!;
                            if (
                              !workflow.collaborationTurnId ||
                              uploadingMaterialRef.current ||
                              hasRunning
                            )
                              return;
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
                                .then(() =>
                                  Promise.all([conversationQuery.refetch(), workflowRun.refetch()]),
                                )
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
                        botName={directBot?.name}
                        frozenRole={frozenRole}
                        attemptId={conversation.workflow.attemptId}
                        turnId={conversation.workflow.supplementTurnId}
                        send={sendWorkflowSupplement}
                        onSent={async () => {
                          await Promise.all([messagesQuery.refetch(), conversationQuery.refetch()]);
                        }}
                      />
                    )}
                    {!workflow?.collaborationTurnId && !workflow?.supplementTurnId ? (
                      <Text style={styles.empty}>
                        {stateLabel ? stateLabel + " · " : ""}
                        {tr("当前节点会话只读", "This node session is read-only")}
                      </Text>
                    ) : null}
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
                member && !member.archivedAt && memberBotId && memberThreadId && memberWorkspace ? (
                  <BotDirectComposer
                    key={`${serverUrl}:${conversationId}:${memberThreadId}`}
                    conversation={conversation}
                    bot={member}
                    isFocused={focused}
                    member={{
                      botId: memberBotId,
                      threadId: memberThreadId,
                      workspacePath: memberWorkspace,
                    }}
                    hasRunning={hasRunning}
                    onCancel={() => void stopReply()}
                    onSent={refreshMessagesAfterSend}
                  />
                ) : (
                  <Text style={styles.empty}>
                    {tr(
                      "成员原会话不可用，返回群聊核对。",
                      "Original member session unavailable. Return to the group.",
                    )}
                  </Text>
                )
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
        </View>
        {previewOpen && workspacePath ? (
          <>
            {widePreview ? (
              <GestureDetector gesture={resizeGesture}>
                <View
                  accessibilityLabel={tr("调整预览宽度", "Resize workspace preview")}
                  style={{ width: 8, alignItems: "center", justifyContent: "center" }}
                >
                  <View
                    style={{
                      width: 3,
                      height: 36,
                      borderRadius: 3,
                      backgroundColor: theme.borderStrong,
                    }}
                  />
                </View>
              </GestureDetector>
            ) : null}
            <View
              style={
                widePreview
                  ? { width: clampedPreviewWidth, minHeight: 0 }
                  : { flex: 1, minHeight: 0 }
              }
            >
              <BoundWorkspacePreview
                workspacePath={workspacePath}
                running={hasRunning}
                markdownTarget={markdownPath ? { path: markdownPath, workspacePath } : undefined}
                onClose={() => setPreviewOpen(false)}
              />
            </View>
          </>
        ) : null}
      </View>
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
    justifyContent: "flex-end",
    paddingHorizontal: 16,
    paddingVertical: 5,
  },
  stopText: { color: theme.danger, fontSize: 12, fontWeight: "700" },
  disabled: { opacity: 0.45 },
  loadMore: { alignItems: "center", paddingVertical: 8 },
  error: { color: theme.danger, fontSize: 13, textAlign: "center", padding: 10 },
  empty: { color: theme.textSecondary, fontSize: 13, textAlign: "center", marginTop: 30 },
}));
