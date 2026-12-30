import { appLocale, isChineseAppLocale } from "@/lib/app-locale";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useSelector } from "@legendapp/state/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ThreadSummary } from "codex-relay/api-schema";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SectionList,
  View,
  type SectionListData,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";

import { Icon } from "@/components/ui/icon";
import { SearchableListHeader } from "@/components/ui/searchable-list-header";
import {
  AppBottomSheet,
  AppBottomSheetTextInput,
  SheetActionRow,
} from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { ThemedText } from "@/components/themed-text";
import { HoverablePressable } from "@/components/ui/hoverable-pressable";
import { useTheme } from "@/hooks/use-theme";
import {
  hasCodexRelaySession,
  getCodexRelayCacheIdentity,
  listBotSessionBindings as rawListBotSessionBindings,
} from "@/lib/codex-relay-api";
import { hapticLightImpact, hapticSelection, hapticSuccess } from "@/lib/haptics";
import {
  archiveThreadServerState as rawArchiveThreadServerState,
  fetchOlderThreadsState as rawFetchOlderThreadsState,
  fetchThreadsState as rawFetchThreadsState,
  regenerateThreadTitleServerState as rawRegenerateThreadTitleServerState,
  renameThreadServerState as rawRenameThreadServerState,
  serverStateKeys,
  serverStateQueryFns,
} from "@/lib/server-state";
import { workspaceName } from "@/lib/workspace-name";
import {
  chatStore$,
  requestThreadStreamReconnect,
  setActiveThread,
  setHasPairedSession,
} from "@/state/chat-store";
import { pinnedThreadStore$, togglePinnedThread, unpinThread } from "@/state/pinned-thread-store";
import { titlebarInset } from "./workspace-layout";
import {
  conversationsViewStore$,
  toggleConversationsGroupingMode,
  type ConversationsGroupingMode,
} from "@/state/conversations-view-store";

import {
  mergeSessionList,
  filterSessionList,
  sessionAssociationOptions,
  sessionBindingLabel,
  sessionGateLabel,
  sessionProjectPath,
  type SessionListItem,
  type SessionOriginFilter,
} from "./session-list-model";

type Period = "pinned" | "today" | "yesterday" | "week" | "month" | "earlier";
type GroupingMode = ConversationsGroupingMode;
type ThreadSection = { key: string; title: string; data: SessionListItem[] };
type ThreadGlyph = "agentAtom" | "branch" | "file" | "folder" | "terminal" | "bot" | "workflow";

export type ConversationsHomeProps = {
  variant?: "screen" | "sidebar";
  selectedThreadId?: string;
  onSelectThread?: (thread: ThreadSummary) => void;
  onSelectSession?: (thread: SessionListItem) => void;
  onCreateNewChat?: () => void;
};

export function ConversationsHome({
  variant = "screen",
  selectedThreadId,
  onSelectThread,
  onSelectSession,
  onCreateNewChat,
}: ConversationsHomeProps = {}) {
  const {
    archiveThreadServerState,
    fetchOlderThreadsState,
    fetchThreadsState,
    regenerateThreadTitleServerState,
    renameThreadServerState,
    listBotSessionBindings,
  } = useComputerOperations({
    archiveThreadServerState: rawArchiveThreadServerState,
    fetchOlderThreadsState: rawFetchOlderThreadsState,
    fetchThreadsState: rawFetchThreadsState,
    regenerateThreadTitleServerState: rawRegenerateThreadTitleServerState,
    renameThreadServerState: rawRenameThreadServerState,
    listBotSessionBindings: rawListBotSessionBindings,
  });

  const queryClient = useQueryClient();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const hasPairedSession = useSelector(() => chatStore$.hasPairedSession.get());
  const pinnedThreadIds = useSelector(() => pinnedThreadStore$.threadIds.get());
  const cachedThreadIds = useSelector(() => chatStore$.threadIds.get());
  const cachedThreadsById = useSelector(() => chatStore$.threadsById.get());
  const [originFilter, setOriginFilter] = useState<SessionOriginFilter>("all");
  const [botFilter, setBotFilter] = useState<string | undefined>();
  const [workflowFilter, setWorkflowFilter] = useState<string | undefined>();
  const [associationSheet, setAssociationSheet] = useState<"bot" | "workflow" | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const groupingMode = useSelector(() => {
    const mode = conversationsViewStore$.groupingMode.get();
    return mode === "project" ? "project" : "time";
  });
  const [collapsedSectionKeys, setCollapsedSectionKeys] = useState<Set<string>>(() => new Set());
  const [threadWithActions, setThreadWithActions] = useState<ThreadSummary>();
  const [isRenamingThread, setIsRenamingThread] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const canLoadOlder = useRef(false);
  const olderThreadsMutation = useMutation({
    mutationKey: [...serverStateKeys.threads(), "older"],
    mutationFn: () => fetchOlderThreadsState(queryClient),
  });
  const refreshThreadsMutation = useMutation({
    mutationKey: [...serverStateKeys.threads(), "refresh"],
    mutationFn: () => fetchThreadsState(queryClient, { refresh: true }),
  });

  const renameThreadMutation = useMutation({
    mutationFn: ({ threadId, title }: { threadId: string; title: string }) =>
      renameThreadServerState(queryClient, threadId, { title }),
  });
  const regenerateTitleMutation = useMutation({
    mutationFn: (threadId: string) => regenerateThreadTitleServerState(queryClient, threadId),
  });
  const archiveThreadMutation = useMutation({
    mutationFn: (threadId: string) => archiveThreadServerState(queryClient, threadId),
  });

  useEffect(() => {
    setHasPairedSession(hasCodexRelaySession());
  }, []);

  const threadsQuery = useQuery({
    queryKey: serverStateKeys.threads(),
    queryFn: serverStateQueryFns.threads,
    enabled: hasPairedSession,
    staleTime: 5_000,
  });
  const canMutateAppServerThreads = threadsQuery.data?.source === "app-server";
  const isPinnedThreadWithActions = Boolean(
    threadWithActions && pinnedThreadIds.includes(threadWithActions.id),
  );

  function closeThreadActions() {
    setThreadWithActions(undefined);
    setIsRenamingThread(false);
    setRenameDraft("");
  }

  function openThreadActions(thread: ThreadSummary) {
    hapticLightImpact();
    setThreadWithActions(thread);
    setRenameDraft(thread.title);
    setIsRenamingThread(false);
  }

  async function saveThreadTitle() {
    const title = renameDraft.trim();
    if (!threadWithActions || !canMutateAppServerThreads || !title) return;
    try {
      await renameThreadMutation.mutateAsync({ threadId: threadWithActions.id, title });
      hapticSuccess();
      closeThreadActions();
    } catch (caught) {
      Alert.alert(
        zh ? "无法修改标题" : "Couldn’t rename chat",
        caught instanceof Error ? caught.message : "Unable to rename this chat.",
      );
    }
  }

  async function regenerateThreadTitle() {
    if (!threadWithActions || !canMutateAppServerThreads) return;
    try {
      await regenerateTitleMutation.mutateAsync(threadWithActions.id);
      hapticSuccess();
      closeThreadActions();
    } catch {
      void queryClient.invalidateQueries({ queryKey: serverStateKeys.threads() });
      Alert.alert(
        zh ? "无法重新生成标题" : "Couldn’t regenerate title",
        zh
          ? "标题生成失败，请检查连接后重试。"
          : "Title generation failed. Check your connection and try again.",
      );
    }
  }

  async function removeThread(threadId: string) {
    if (archiveThreadMutation.isPending) return;
    try {
      const response = await archiveThreadMutation.mutateAsync(threadId);
      unpinThread(threadId);
      if (chatStore$.activeThreadId.peek() === threadId) {
        setActiveThread(response.threads[0]?.id);
      }
      hapticSuccess();
      closeThreadActions();
    } catch (caught) {
      Alert.alert(
        zh ? "无法移除会话" : "Couldn’t remove chat",
        caught instanceof Error ? caught.message : zh ? "请检查连接后重试。" : "Please try again.",
      );
    }
  }

  function confirmRemoveThread() {
    if (!threadWithActions || !canMutateAppServerThreads || archiveThreadMutation.isPending) return;
    const thread = threadWithActions;
    Alert.alert(
      zh ? "移除会话？" : "Remove chat?",
      zh
        ? `“${thread.title}”将从会话列表移除，历史记录仍会保留。`
        : `"${thread.title}" will be removed from the conversation list. Its history will be kept.`,
      [
        { style: "cancel", text: zh ? "取消" : "Cancel" },
        {
          style: "destructive",
          text: zh ? "移除" : "Remove",
          onPress: () => void removeThread(thread.id),
        },
      ],
    );
  }

  const locale = appLocale;
  const zh = isChineseAppLocale;

  const bindings = useQuery({
    queryKey: ["session-bindings", getCodexRelayCacheIdentity()],
    queryFn: listBotSessionBindings,
    enabled: hasPairedSession,
    refetchInterval: 5000,
  });
  const threads = useMemo(() => {
    const free =
      threadsQuery.data?.threads ??
      cachedThreadIds.map((id) => cachedThreadsById[id]).filter(Boolean);
    return mergeSessionList(free, bindings.data ?? []);
  }, [cachedThreadIds, cachedThreadsById, threadsQuery.data?.threads, bindings.data]);
  const filteredThreads = useMemo(
    () =>
      filterSessionList(threads, originFilter, searchQuery, {
        botId: botFilter,
        workflowId: workflowFilter,
      }),
    [threads, originFilter, searchQuery, botFilter, workflowFilter],
  );

  const botOptions = useMemo(() => sessionAssociationOptions(threads, "bot"), [threads]);
  const workflowOptions = useMemo(() => sessionAssociationOptions(threads, "workflow"), [threads]);
  const sections = useMemo(() => {
    if (groupingMode === "project") return buildProjectSections(filteredThreads, zh);
    return buildTimeSections(filteredThreads, pinnedThreadIds, zh);
  }, [filteredThreads, groupingMode, pinnedThreadIds, zh]);
  const sectionCounts = useMemo(
    () => new Map(sections.map((section) => [section.key, section.data.length])),
    [sections],
  );
  const displayedSections = useMemo(() => {
    if (searchQuery.trim()) return sections;
    return sections.map((section) =>
      collapsedSectionKeys.has(section.key) ? { ...section, data: [] } : section,
    );
  }, [collapsedSectionKeys, searchQuery, sections]);

  function toggleSection(sectionKey: string) {
    hapticSelection();
    setCollapsedSectionKeys((current) => {
      const next = new Set(current);
      if (next.has(sectionKey)) next.delete(sectionKey);
      else next.add(sectionKey);
      return next;
    });
  }

  function openThread(thread: SessionListItem) {
    hapticSelection();
    if (onSelectSession) {
      onSelectSession(thread);
      return;
    }
    if (thread.binding) {
      const b = thread.binding;
      router.push({
        pathname: "/bot-chat/[conversationId]",
        params: {
          conversationId: b.conversationId,
          ...(b.kind === "group"
            ? { memberBotId: b.botId, memberThreadId: b.threadId ?? undefined }
            : {}),
        },
      });
      return;
    }
    setActiveThread(thread.id);
    requestThreadStreamReconnect(thread.id);
    if (onSelectThread) {
      onSelectThread(thread);
    } else {
      router.push("/chat");
    }
  }

  function createNewChat() {
    hapticSelection();
    setActiveThread(undefined);
    if (onCreateNewChat) {
      onCreateNewChat();
    } else {
      router.push("/chat");
    }
  }

  function toggleSearch() {
    setSearchOpen((open) => !open);
    if (searchOpen) setSearchQuery("");
  }

  function toggleGroupingMode() {
    hapticSelection();
    toggleConversationsGroupingMode();
  }

  function loadOlderThreads() {
    if (
      !hasPairedSession ||
      !threadsQuery.data?.nextCursor ||
      threadsQuery.isFetching ||
      olderThreadsMutation.isPending ||
      refreshThreadsMutation.isPending
    ) {
      return;
    }
    canLoadOlder.current = false;
    void olderThreadsMutation.mutateAsync().catch(() => undefined);
  }

  function refreshThreads() {
    canLoadOlder.current = false;
    olderThreadsMutation.reset();
    void refreshThreadsMutation.mutateAsync().catch(() => undefined);
    void bindings.refetch();
  }

  function loadOlderAtEnd() {
    if (
      canLoadOlder.current &&
      !searchQuery.trim() &&
      !threadsQuery.error &&
      !olderThreadsMutation.error &&
      !refreshThreadsMutation.error
    ) {
      loadOlderThreads();
    }
  }

  const paginationFooter = olderThreadsMutation.isPending ? (
    <View style={styles.paginationFooter}>
      <ActivityIndicator color={theme.textSecondary} />
      <ThemedText style={styles.paginationText}>
        {zh ? "正在加载更早的会话…" : "Loading earlier conversations…"}
      </ThemedText>
    </View>
  ) : refreshThreadsMutation.error || olderThreadsMutation.error || threadsQuery.error ? (
    <Pressable
      accessibilityRole="button"
      onPress={
        refreshThreadsMutation.error || threadsQuery.error ? refreshThreads : loadOlderThreads
      }
      style={styles.paginationFooter}
    >
      <ThemedText style={styles.paginationText}>
        {zh ? "加载失败，点击重试" : "Couldn’t load conversations. Tap to retry"}
      </ThemedText>
    </Pressable>
  ) : threadsQuery.data?.nextCursor === null && threads.length > 0 ? (
    <View style={styles.paginationFooter}>
      <ThemedText style={styles.paginationText}>
        {zh ? "已加载全部会话" : "All conversations loaded"}
      </ThemedText>
    </View>
  ) : null;

  const RootContainer = variant === "sidebar" ? View : SafeAreaView;
  const rootContainerProps =
    variant === "sidebar"
      ? {
          style: [
            styles.screen,
            styles.sidebarContainer,
            { backgroundColor: theme.background, paddingTop: titlebarInset(insets.top) },
          ],
        }
      : {
          edges: ["top", "left", "right"] as const,
          style: [styles.screen, { backgroundColor: theme.background }],
        };

  return (
    <RootContainer {...rootContainerProps}>
      <SearchableListHeader
        title="Codex"
        searchOpen={searchOpen}
        query={searchQuery}
        searchLabel={zh ? "搜索会话" : "Search conversations"}
        closeLabel={zh ? "关闭搜索" : "Close search"}
        clearLabel={zh ? "清除搜索" : "Clear search"}
        onToggleSearch={toggleSearch}
        onChangeQuery={setSearchQuery}
        hideTitle={variant === "sidebar"}
        rightAction={
          <View style={styles.rightActionContainer}>
            {variant === "sidebar" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={zh ? "新建会话" : "New chat"}
                onPress={createNewChat}
                style={({ pressed }) => [styles.sidebarNewChatButton, pressed && styles.pressed]}
              >
                <Icon name="newChat" size={18} tintColor={theme.accent} />
              </Pressable>
            ) : null}
            <GroupingButton mode={groupingMode} zh={zh} onPress={toggleGroupingMode} />
          </View>
        }
      />

      <View
        style={{
          flexDirection: "row",
          flexWrap: variant === "sidebar" ? "wrap" : "nowrap",
          gap: 8,
          paddingHorizontal: 16,
          paddingVertical: 7,
        }}
      >
        {(["all", "free", "bot", "workflow"] as const).map((item, i) => (
          <Pressable
            key={item}
            accessibilityRole="button"
            accessibilityState={{ selected: originFilter === item }}
            onPress={() => setOriginFilter(item)}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: 14,
              backgroundColor: originFilter === item ? theme.backgroundSelected : theme.background,
            }}
          >
            <Text
              style={{
                fontSize: 13,
                color: originFilter === item ? theme.accent : theme.textSecondary,
              }}
            >
              {
                (zh ? ["全部", "自由会话", "BOT", "Workflow"] : ["All", "Free", "BOT", "Workflow"])[
                  i
                ]
              }
            </Text>
          </Pressable>
        ))}
      </View>
      {botOptions.length || workflowOptions.length || botFilter || workflowFilter ? (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 8,
            paddingHorizontal: 16,
            paddingBottom: 6,
          }}
        >
          {(
            [
              ["bot", botOptions, botFilter],
              ["workflow", workflowOptions, workflowFilter],
            ] as const
          ).map(([kind, options, selected]) =>
            options.length || selected ? (
              <Pressable
                key={kind}
                accessibilityRole="button"
                accessibilityLabel={
                  kind === "bot"
                    ? zh
                      ? "按 BOT 筛选"
                      : "Filter by BOT"
                    : zh
                      ? "按 Workflow 实例筛选"
                      : "Filter by Workflow instance"
                }
                onPress={() => setAssociationSheet(kind)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderRadius: 12,
                  backgroundColor: selected ? theme.backgroundSelected : theme.backgroundElement,
                }}
              >
                <Text
                  style={{ fontSize: 13, color: selected ? theme.accent : theme.textSecondary }}
                >
                  {kind === "bot" ? "BOT" : "Workflow"}:{" "}
                  {options.find((o) => o.id === selected)?.label ??
                    (selected ? (zh ? "所选实例" : "Selected") : zh ? "全部" : "All")}{" "}
                  ▾
                </Text>
              </Pressable>
            ) : null,
          )}
        </View>
      ) : null}
      {bindings.error ? (
        <Pressable onPress={() => void bindings.refetch()}>
          <ThemedText style={styles.paginationText}>
            {zh
              ? "BOT/Workflow 会话加载失败，点击重试"
              : "BOT/Workflow sessions unavailable. Tap to retry."}
          </ThemedText>
        </Pressable>
      ) : null}
      <SectionList
        key={groupingMode}
        sections={displayedSections as readonly SectionListData<SessionListItem, ThreadSection>[]}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => {
          canLoadOlder.current = true;
        }}
        onEndReached={loadOlderAtEnd}
        onScroll={({ nativeEvent }) => {
          const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
          if (
            contentSize.height - contentOffset.y - layoutMeasurement.height <=
            layoutMeasurement.height * 0.3
          ) {
            loadOlderAtEnd();
          }
        }}
        scrollEventThrottle={64}
        onEndReachedThreshold={0.3}
        onRefresh={refreshThreads}
        refreshing={refreshThreadsMutation.isPending}
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        ListFooterComponent={paginationFooter}
        renderSectionHeader={({ section }) => {
          const collapsed = collapsedSectionKeys.has(section.key) && !searchQuery.trim();
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${section.title}, ${sectionCounts.get(section.key) ?? 0} conversations`}
              accessibilityState={{ expanded: !collapsed }}
              onPress={() => toggleSection(section.key)}
              style={({ pressed }) => [
                styles.sectionHeader,
                pressed && styles.sectionHeaderPressed,
              ]}
            >
              <Icon
                name={collapsed ? "chevronRight" : "expand"}
                size={15}
                tintColor={theme.textMuted}
                strokeWidth={2.2}
              />
              <ThemedText style={styles.sectionTitle}>{section.title}</ThemedText>
              <ThemedText style={styles.sectionCount}>
                {sectionCounts.get(section.key) ?? 0}
              </ThemedText>
            </Pressable>
          );
        }}
        renderItem={({ item }) => (
          <ThreadRow
            thread={item}
            pinned={pinnedThreadIds.includes(item.id)}
            selected={item.id === selectedThreadId}
            variant={variant}
            zh={zh}
            onPress={() => openThread(item)}
            onLongPress={item.binding ? undefined : () => openThreadActions(item)}
            onOpenActions={item.binding ? undefined : () => openThreadActions(item)}
          />
        )}
        ListEmptyComponent={
          threadsQuery.error ? null : (
            <View style={styles.emptyState}>
              <View style={styles.emptyIcon}>
                <Icon name="newChat" size={22} tintColor={theme.textSecondary} />
              </View>
              <ThemedText style={styles.emptyTitle}>
                {searchQuery
                  ? zh
                    ? "没有匹配的会话"
                    : "No matching conversations"
                  : zh
                    ? "开始一个新会话"
                    : "Start a new conversation"}
              </ThemedText>
            </View>
          )
        }
      />

      {variant !== "sidebar" ? (
        <View pointerEvents="box-none" style={styles.fabDock}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New chat"
            onPress={createNewChat}
            style={({ pressed }) => [styles.newFab, pressed && styles.pressed]}
          >
            <Icon name="newChat" size={26} tintColor={theme.onAccent} />
          </Pressable>
        </View>
      ) : null}
      <AppBottomSheet
        visible={associationSheet !== null}
        onClose={() => setAssociationSheet(null)}
        title={
          associationSheet === "bot"
            ? zh
              ? "筛选 BOT"
              : "Filter BOT"
            : zh
              ? "筛选 Workflow 实例"
              : "Filter Workflow instance"
        }
      >
        <SheetActionRow
          icon="search"
          accessibilityLabel={zh ? "全部" : "All"}
          title={zh ? "全部" : "All"}
          selected={associationSheet === "bot" ? !botFilter : !workflowFilter}
          onPress={() => {
            if (associationSheet === "bot") setBotFilter(undefined);
            else setWorkflowFilter(undefined);
            setAssociationSheet(null);
          }}
        />
        {(associationSheet === "bot" ? botOptions : workflowOptions).map((o) => (
          <SheetActionRow
            key={o.id}
            icon="agentAtom"
            accessibilityLabel={o.label}
            title={o.label}
            selected={(associationSheet === "bot" ? botFilter : workflowFilter) === o.id}
            onPress={() => {
              if (associationSheet === "bot") setBotFilter(o.id);
              else setWorkflowFilter(o.id);
              setAssociationSheet(null);
            }}
          />
        ))}
      </AppBottomSheet>
      <AppBottomSheet
        onBack={isRenamingThread ? () => setIsRenamingThread(false) : undefined}
        onClose={closeThreadActions}
        scrollable={false}
        subtitle={
          isRenamingThread
            ? zh
              ? "为此会话设置一个标题。"
              : "Choose a clear title for this chat."
            : threadWithActions?.title
        }
        title={
          isRenamingThread ? (zh ? "编辑标题" : "Rename chat") : zh ? "会话操作" : "Chat actions"
        }
        visible={Boolean(threadWithActions)}
      >
        {isRenamingThread ? (
          <View style={styles.renameSheet}>
            <AppBottomSheetTextInput
              autoCapitalize="sentences"
              autoCorrect
              cursorColor={theme.text}
              editable={!renameThreadMutation.isPending}
              onChangeText={setRenameDraft}
              onSubmitEditing={() => void saveThreadTitle()}
              placeholder={zh ? "会话标题" : "Chat title"}
              placeholderTextColor={theme.textSecondary}
              returnKeyType="done"
              selectionColor={theme.accentMuted}
              style={[styles.renameSheetInput, { borderColor: theme.border, color: theme.text }]}
              value={renameDraft}
            />
            <View style={styles.renameSheetActions}>
              <Button
                accessibilityLabel={zh ? "取消修改标题" : "Cancel chat rename"}
                disabled={renameThreadMutation.isPending}
                onPress={() => setIsRenamingThread(false)}
                size="default"
                variant="ghost"
              >
                <Text style={{ color: theme.textSecondary }}>{zh ? "取消" : "Cancel"}</Text>
              </Button>
              <Button
                accessibilityLabel={zh ? "保存标题" : "Save chat name"}
                disabled={
                  !renameDraft.trim() ||
                  renameDraft.trim() === threadWithActions?.title ||
                  renameThreadMutation.isPending
                }
                onPress={() => void saveThreadTitle()}
                size="default"
              >
                <Text>{zh ? "保存" : "Save"}</Text>
              </Button>
            </View>
          </View>
        ) : threadWithActions ? (
          <>
            <SheetActionRow
              accessibilityLabel={isPinnedThreadWithActions ? "Unpin chat" : "Pin chat"}
              icon="pin"
              onPress={() => {
                togglePinnedThread(threadWithActions.id);
                closeThreadActions();
              }}
              title={
                isPinnedThreadWithActions
                  ? zh
                    ? "取消置顶"
                    : "Unpin chat"
                  : zh
                    ? "置顶"
                    : "Pin chat"
              }
            />
            {canMutateAppServerThreads ? (
              <>
                <SheetActionRow
                  accessibilityLabel={zh ? "编辑标题" : "Rename chat"}
                  icon="newChat"
                  onPress={() => setIsRenamingThread(true)}
                  title={zh ? "编辑标题" : "Rename chat"}
                />
                <SheetActionRow
                  accessibilityLabel={zh ? "重新生成标题" : "Regenerate title"}
                  disabled={
                    regenerateTitleMutation.isPending || threadWithActions.state === "running"
                  }
                  icon="refresh"
                  onPress={() => void regenerateThreadTitle()}
                  title={
                    regenerateTitleMutation.isPending
                      ? zh
                        ? "正在生成标题…"
                        : "Generating title…"
                      : zh
                        ? "重新生成标题"
                        : "Regenerate title"
                  }
                />
                <SheetActionRow
                  accessibilityLabel={zh ? "移除会话" : "Remove chat"}
                  disabled={archiveThreadMutation.isPending}
                  icon="archive"
                  iconTintColor={theme.danger}
                  onPress={confirmRemoveThread}
                  subtitle={zh ? "保留历史记录" : "Keeps chat history"}
                  title={
                    archiveThreadMutation.isPending
                      ? zh
                        ? "正在移除会话…"
                        : "Removing chat…"
                      : zh
                        ? "移除会话"
                        : "Remove chat"
                  }
                />
              </>
            ) : null}
          </>
        ) : null}
      </AppBottomSheet>
    </RootContainer>
  );
}

function ThreadRow({
  thread,
  pinned,
  selected,
  variant,
  zh,
  onPress,
  onLongPress,
  onOpenActions,
}: {
  thread: SessionListItem;
  pinned: boolean;
  selected?: boolean;
  variant?: "screen" | "sidebar";
  zh: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  onOpenActions?: () => void;
}) {
  const theme = useTheme();
  const preview =
    thread.lastMessagePreview || thread.lastResult || thread.lastPrompt || thread.cwd || "";
  const visual = threadVisual(thread, theme);
  const gate = sessionGateLabel(thread.binding, zh);
  const isSidebar = variant === "sidebar";

  return (
    <HoverablePressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed, hovered }) => [
        styles.threadRow,
        isSidebar && styles.threadRowSidebar,
        selected && { backgroundColor: theme.backgroundElement },
        hovered && !selected && { backgroundColor: theme.tintSoft },
        pressed && styles.rowPressed,
      ]}
    >
      {({ hovered }) => (
        <>
          <View
            style={[
              styles.threadIcon,
              isSidebar && styles.threadIconSidebar,
              { backgroundColor: visual.background },
            ]}
          >
            <Icon
              name={visual.icon}
              size={isSidebar ? 18 : 22}
              tintColor={visual.foreground}
              strokeWidth={1.8}
            />
          </View>
          <View style={styles.threadCopy}>
            <ThemedText
              numberOfLines={1}
              style={[styles.threadTitle, isSidebar && styles.threadTitleSidebar]}
            >
              {thread.title || "New Chat"}
            </ThemedText>
            <ThemedText
              numberOfLines={1}
              style={[styles.threadPreview, isSidebar && styles.threadPreviewSidebar]}
            >
              {[sessionBindingLabel(thread.binding), preview].filter(Boolean).join(" · ") ||
                (zh ? "暂无消息" : "No messages yet")}
            </ThemedText>
          </View>
          <View style={styles.threadMeta}>
            {isSidebar && hovered && onOpenActions ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={zh ? "更多操作" : "More options"}
                hitSlop={8}
                onPress={(event) => {
                  event.stopPropagation?.();
                  onOpenActions();
                }}
                style={styles.moreButton}
              >
                <Icon name="moreHorizontal" size={16} tintColor={theme.textSecondary} />
              </Pressable>
            ) : (
              <>
                <ThemedText numberOfLines={1} style={styles.threadDate}>
                  {relativeDate(activityTime(thread), zh)}
                </ThemedText>
                {gate ? (
                  <ThemedText
                    numberOfLines={1}
                    style={[
                      styles.gateBadge,
                      {
                        backgroundColor:
                          gate.tone === "success"
                            ? theme.successSoft
                            : gate.tone === "danger"
                              ? theme.dangerSoft
                              : theme.backgroundElement,
                        color:
                          gate.tone === "success"
                            ? theme.success
                            : gate.tone === "danger"
                              ? theme.danger
                              : theme.textSecondary,
                      },
                    ]}
                  >
                    {gate.text}
                  </ThemedText>
                ) : null}
                {pinned ? <Icon name="pin" size={12} tintColor={theme.textMuted} /> : null}
              </>
            )}
          </View>
        </>
      )}
    </HoverablePressable>
  );
}

function GroupingButton({
  mode,
  zh,
  onPress,
}: {
  mode: GroupingMode;
  zh: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const isProject = mode === "project";
  const currentLabel = isProject ? (zh ? "项目" : "Project") : zh ? "时间" : "Time";
  const nextLabel = isProject ? (zh ? "时间" : "time") : zh ? "项目" : "project";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        zh ? `当前按${currentLabel}分组，切换为按${nextLabel}分组` : `Grouped by ${currentLabel}`
      }
      accessibilityHint={zh ? undefined : `Switch to grouping by ${nextLabel}`}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.groupingButton, pressed && styles.pressed]}
    >
      <Icon
        name={isProject ? "folder" : "clock"}
        size={16}
        tintColor={theme.accent}
        strokeWidth={2}
      />
      <ThemedText style={styles.groupingButtonLabel}>{currentLabel}</ThemedText>
    </Pressable>
  );
}

function threadVisual(
  thread: SessionListItem,
  theme: ReturnType<typeof useTheme>,
): {
  icon: ThreadGlyph;
  background: string;
  foreground: string;
} {
  const hint = `${thread.title || ""} ${thread.cwd || ""}`.toLocaleLowerCase();
  let icon: ThreadGlyph = "terminal";

  if (thread.cwd?.startsWith("/") || hint.includes("project") || hint.includes("目录")) {
    icon = "folder";
  } else if (hint.includes("git") || hint.includes("repo") || hint.includes("pull request")) {
    icon = "branch";
  } else if (hint.includes("file") || hint.includes("文档") || hint.includes("readme")) {
    icon = "file";
  } else if (hint.includes("分析") || hint.includes("复盘") || hint.includes("review")) {
    icon = "agentAtom";
  }

  if (thread.binding) icon = thread.binding.origin === "workflow" ? "workflow" : "bot";

  let hash = 0;
  for (let index = 0; index < thread.id.length; index += 1) {
    hash = (hash * 31 + thread.id.charCodeAt(index)) >>> 0;
  }
  const iconPalettes = [
    { background: theme.successSoft, foreground: theme.agentTeal },
    { background: theme.tintSoft, foreground: theme.agentViolet },
    { background: theme.accentSoft, foreground: theme.accent },
    { background: theme.dangerSoft, foreground: theme.danger },
    { background: theme.successSoft, foreground: theme.success },
  ] as const;
  const palette = iconPalettes[hash % iconPalettes.length];
  return { icon, ...palette };
}

function buildTimeSections(
  threads: SessionListItem[],
  pinnedIds: string[],
  zh: boolean,
): ThreadSection[] {
  const pinned = threads.filter((thread) => pinnedIds.includes(thread.id));
  const normal = threads.filter((thread) => !pinnedIds.includes(thread.id));
  const buckets: Record<Exclude<Period, "pinned">, SessionListItem[]> = {
    today: [],
    yesterday: [],
    week: [],
    month: [],
    earlier: [],
  };
  for (const thread of normal) buckets[datePeriod(activityTime(thread))].push(thread);
  const labels: Record<Period, string> = zh
    ? {
        pinned: "置顶",
        today: "今天",
        yesterday: "昨天",
        week: "本周",
        month: "本月",
        earlier: "更早",
      }
    : {
        pinned: "Pinned",
        today: "Today",
        yesterday: "Yesterday",
        week: "This Week",
        month: "This Month",
        earlier: "Earlier",
      };
  const ordered: [Period, SessionListItem[]][] = [
    ["pinned", pinned],
    ["today", buckets.today],
    ["yesterday", buckets.yesterday],
    ["week", buckets.week],
    ["month", buckets.month],
    ["earlier", buckets.earlier],
  ];
  return ordered
    .filter(([, data]) => data.length > 0)
    .map(([key, data]) => ({ key, title: labels[key], data }));
}

function buildProjectSections(threads: SessionListItem[], zh: boolean): ThreadSection[] {
  const groups = new Map<string, ThreadSection>();

  for (const thread of threads) {
    const projectPath = sessionProjectPath(thread);
    const title =
      workspaceName(projectPath) ??
      (thread.binding?.origin === "workflow"
        ? zh
          ? "项目归属待核实"
          : "Unresolved project"
        : zh
          ? "无项目"
          : "No Project");
    const key = projectPath ?? title;
    const group = groups.get(key);
    if (group) {
      group.data.push(thread);
    } else {
      groups.set(key, { key: `project:${key}`, title, data: [thread] });
    }
  }

  return [...groups.values()];
}

function activityTime(thread: ThreadSummary) {
  return new Date(thread.lastActivityAt || thread.updatedAt || thread.createdAt);
}

function datePeriod(date: Date): Exclude<Period, "pinned"> {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.floor((startToday - startDate) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return "week";
  const monthAgo = new Date(now);
  monthAgo.setMonth(monthAgo.getMonth() - 1);
  if (date.getTime() > monthAgo.getTime()) return "month";
  return "earlier";
}

function relativeDate(date: Date, zh: boolean) {
  const now = Date.now();
  const diff = Math.max(0, now - date.getTime());
  const minutes = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  if (minutes < 1) return zh ? "刚刚" : "now";
  if (minutes < 60) return zh ? `${minutes}分钟前` : `${minutes}m`;
  if (hours < 24) return zh ? `${hours}小时前` : `${hours}h`;
  if (days === 1) return zh ? "昨天" : "Yesterday";
  if (days < 7) return zh ? `${days}天前` : `${days}d`;
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

const styles = StyleSheet.create((theme) => ({
  screen: { flex: 1, backgroundColor: theme.background },
  renameSheet: { gap: 14 },
  renameSheetInput: {
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 15,
    lineHeight: 20,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  renameSheetActions: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  groupingButton: {
    height: 34,
    minWidth: 72,
    paddingHorizontal: 10,
    borderRadius: 17,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: theme.backgroundElement,
    borderWidth: 1,
    borderColor: theme.accent,
  },
  groupingButtonLabel: {
    color: theme.accent,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: "600",
  },
  listContent: { paddingBottom: 92 },
  paginationFooter: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 22,
    paddingVertical: 20,
  },
  paginationText: { color: theme.textSecondary, fontSize: 13 },
  sectionHeader: {
    alignItems: "center",
    backgroundColor: theme.backgroundElement,
    flexDirection: "row",
    gap: 8,
    height: 38,
    paddingHorizontal: 22,
  },
  sectionHeaderPressed: {
    backgroundColor: theme.backgroundElement,
  },
  sectionTitle: {
    color: theme.textSecondary,
    flex: 1,
    fontSize: 15.5,
    fontWeight: "600",
    lineHeight: 19,
  },
  sectionCount: {
    color: theme.textSecondary,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 16,
  },
  threadRow: {
    minHeight: 66,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
    borderBottomWidth: 0.5,
    borderBottomColor: theme.backgroundElement,
  },
  rowPressed: { backgroundColor: theme.backgroundElement },
  threadIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  threadCopy: { flex: 1, minWidth: 0 },
  threadTitle: { color: theme.text, fontSize: 16, fontWeight: "700" },
  threadPreview: { color: theme.textSecondary, fontSize: 13.5, marginTop: 1 },
  threadMeta: {
    minWidth: 58,
    flexDirection: "column",
    alignItems: "flex-end",
    justifyContent: "center",
    gap: 3,
  },
  threadDate: { color: theme.textMuted, fontSize: 12.5, flexShrink: 0 },
  gateBadge: {
    fontSize: 10.5,
    fontWeight: "600",
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  emptyState: { alignItems: "center", justifyContent: "center", paddingTop: 110, gap: 12 },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: theme.backgroundElement,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { color: theme.textSecondary, fontSize: 16 },
  fabDock: {
    position: "absolute",
    left: 22,
    right: 22,
    bottom: 14,
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  newFab: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.accent,
    shadowColor: theme.shadow,
    shadowOpacity: 0.4,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
  },
  pressed: { opacity: 0.64, transform: [{ scale: 0.96 }] },
  rightActionContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  sidebarContainer: {
    flex: 1,
    backgroundColor: theme.background,
  },
  sidebarNewChatButton: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.backgroundElement,
  },
  threadRowSidebar: {
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
  },
  threadIconSidebar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  threadTitleSidebar: {
    fontSize: 14,
    lineHeight: 18,
  },
  threadPreviewSidebar: {
    fontSize: 12,
    lineHeight: 15,
  },
  moreButton: {
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
}));
