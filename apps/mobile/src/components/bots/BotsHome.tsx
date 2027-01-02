import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";

import { DesktopWorkspaceShell } from "@/components/chat/DesktopWorkspaceShell";
import { useDesktopNavigation } from "@/components/chat/desktop-navigation-context";
import { appLocale } from "@/lib/app-locale";
import { Icon } from "@/components/ui/icon";
import { SearchableListHeader } from "@/components/ui/searchable-list-header";
import { Text } from "@/components/ui/text";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import {
  getCodexRelayCacheIdentity,
  hasCodexRelaySession,
  listBotsIncludingArchived as rawListBots,
  listBotConversations as rawListBotConversations,
} from "@/lib/codex-relay-api";

import { botHomeSummary, resolveDirectBotConversation } from "./bot-home";
import { BotAvatar, BotRow, botError, botText } from "./bot-ui";
import { BotChatScreen } from "./BotChatScreen";
import { BotDetailScreen } from "./BotDetailScreen";
import { DesktopDetailInsetProvider } from "@/components/chat/desktop-detail-insets";

type BotSelection =
  | { kind: "conversation"; botId: string; conversationId: string }
  | { kind: "profile"; botId: string };

export function BotsHome({ detailContent }: { detailContent?: ReactNode } = {}) {
  const { listBots, listBotConversations } = useComputerOperations({
    listBots: rawListBots,
    listBotConversations: rawListBotConversations,
  });

  const theme = useTheme();
  const desktop = useDesktopNavigation();
  const sidebarCollapsed = desktop?.sidebarCollapsed ?? false;
  const [serverUrl, setServerUrl] = useState(getCodexRelayCacheIdentity());
  const [paired, setPaired] = useState(hasCodexRelaySession());
  const [focused, setFocused] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<BotSelection>();
  const openRequest = useRef(0);
  const showOverview = () => {
    ++openRequest.current;
    setSelection(undefined);
  };

  useFocusEffect(
    useCallback(() => {
      setPaired(hasCodexRelaySession());
      setServerUrl(getCodexRelayCacheIdentity());
      setFocused(true);
      return () => {
        setFocused(false);
      };
    }, []),
  );
  const botsQuery = useQuery({
    queryKey: ["bots", serverUrl, "including-archived"],
    queryFn: listBots,
    enabled: paired,
    refetchInterval: focused ? 2_000 : false,
  });
  const allBots = botsQuery.data ?? [];
  const bots = allBots.filter((bot) => !bot.archivedAt);
  const term = search.trim().toLocaleLowerCase();
  const visibleBots = bots.filter((bot) =>
    `${bot.name} ${bot.instructions}`.toLocaleLowerCase().includes(term),
  );
  const archivedBots = allBots.filter(
    (bot) => bot.archivedAt && `${bot.name} ${bot.instructions}`.toLocaleLowerCase().includes(term),
  );
  function toggleSearch() {
    setSearchOpen((open) => !open);
    if (searchOpen) {
      setSearch("");
      Keyboard.dismiss();
    }
  }

  const openBot = async (botId: string) => {
    const requested = ++openRequest.current;
    Keyboard.dismiss();
    const show = (next: BotSelection) => {
      if (requested !== openRequest.current) return;
      if (desktop) setSelection(next);
      else if (next.kind === "conversation")
        router.push({
          pathname: "/bot-chat/[conversationId]",
          params: { conversationId: next.conversationId },
        });
      else router.push({ pathname: "/bot/[botId]", params: { botId: next.botId } });
    };
    if (allBots.find((bot) => bot.id === botId)?.archivedAt) {
      show({ kind: "profile", botId });
      return;
    }
    try {
      const latest = await resolveDirectBotConversation(botId, listBotConversations);
      show(
        latest
          ? { kind: "conversation", botId, conversationId: latest.id }
          : { kind: "profile", botId },
      );
    } catch (error) {
      if (requested === openRequest.current)
        Alert.alert(botText("无法加载会话", "Could not load sessions"), botError(error));
    }
  };
  const createBot = () => {
    Keyboard.dismiss();
    router.push("/bot/new");
  };
  if (desktop) {
    const selectedContent = selection ? (
      <DesktopDetailInsetProvider>
        {selection.kind === "conversation" ? (
          <BotChatScreen
            key={selection.conversationId}
            embedded
            conversationId={selection.conversationId}
            onBack={showOverview}
          />
        ) : (
          <BotDetailScreen key={selection.botId} botId={selection.botId} onBack={showOverview} />
        )}
      </DesktopDetailInsetProvider>
    ) : undefined;
    const renderGrid = (items: typeof bots, archived = false) => (
      <View style={styles.desktopGrid}>
        {items.map((bot) => (
          <Pressable
            key={bot.id}
            accessibilityRole="button"
            accessibilityLabel={botText(`打开 BOT ${bot.name}`, `Open BOT ${bot.name}`)}
            onPress={() => openBot(bot.id)}
            style={({ pressed }) => [styles.desktopCard, pressed && styles.pressed]}
          >
            <View style={styles.desktopCardHeader}>
              <BotAvatar bot={bot} size={42} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={styles.desktopCardTitle}>
                  {bot.name}
                </Text>
                <Text numberOfLines={1} style={styles.desktopMeta}>
                  {archived
                    ? botText("已归档", "Archived")
                    : (bot.model ?? botText("跟随默认模型", "Default model"))}
                </Text>
              </View>
              <Icon name="chevronRight" size={16} tintColor={theme.textSecondary} />
            </View>
            <Text numberOfLines={3} style={styles.desktopSummary}>
              {archived
                ? botText("查看历史或恢复", "View history or restore")
                : (botHomeSummary(bot.instructions) ?? botText("未填写描述", "No description"))}
            </Text>
            <View style={styles.desktopCardFooter}>
              <Text style={styles.desktopMeta}>
                {bot.runtimeState === "running"
                  ? botText("执行中", "Running")
                  : bot.runtimeState === "queued"
                    ? botText("排队中", "Queued")
                    : archived
                      ? botText("只读", "Read only")
                      : botText("可用", "Available")}
              </Text>
              {bot.updatedAt ? (
                <Text numberOfLines={1} style={styles.desktopMeta}>
                  {botText("更新于", "Updated")}{" "}
                  {new Date(bot.updatedAt).toLocaleDateString(appLocale)}
                </Text>
              ) : null}
            </View>
          </Pressable>
        ))}
      </View>
    );
    return (
      <DesktopWorkspaceShell
        actions={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              searchOpen
                ? botText("关闭搜索", "Close search")
                : botText("搜索机器人", "Search BOTs")
            }
            onPress={toggleSearch}
            style={styles.desktopIconButton}
          >
            <Icon name={searchOpen ? "x" : "search"} size={18} tintColor={theme.textSecondary} />
          </Pressable>
        }
        sidebar={() => (
          <ScrollView
            contentContainerStyle={styles.desktopSidebarContent}
            keyboardShouldPersistTaps="handled"
          >
            {!sidebarCollapsed && (
              <>
                {searchOpen && (
                  <TextInput
                    autoFocus
                    value={search}
                    onChangeText={setSearch}
                    accessibilityLabel={botText("搜索机器人", "Search BOTs")}
                    placeholder={botText("搜索机器人", "Search BOTs")}
                    placeholderTextColor={theme.textSecondary}
                    style={styles.desktopSearchInput}
                  />
                )}
                <Text style={styles.desktopMeta}>{botText("BOT 管理", "BOT management")}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={botText("新建机器人", "Create a BOT")}
                  onPress={createBot}
                  style={styles.desktopSidebarRow}
                >
                  <Icon name="newThread" size={18} tintColor={theme.accent} />
                  <Text style={{ color: theme.accent }}>{botText("新建 BOT", "New BOT")}</Text>
                </Pressable>
                {visibleBots.map((bot) => (
                  <Pressable
                    key={bot.id}
                    accessibilityRole="button"
                    accessibilityLabel={botText(`打开 BOT ${bot.name}`, `Open BOT ${bot.name}`)}
                    onPress={() => openBot(bot.id)}
                    accessibilityState={{ selected: selection?.botId === bot.id }}
                    style={[
                      styles.desktopSidebarRow,
                      selection?.botId === bot.id && { backgroundColor: theme.backgroundSelected },
                    ]}
                  >
                    <BotAvatar bot={bot} size={29} />
                    <Text numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
                      {bot.name}
                    </Text>
                  </Pressable>
                ))}
                {archivedBots.length ? (
                  <Text style={styles.desktopMeta}>
                    {botText("已归档", "Archived")} · {archivedBots.length}
                  </Text>
                ) : null}
                {archivedBots.map((bot) => (
                  <Pressable
                    key={bot.id}
                    accessibilityRole="button"
                    accessibilityLabel={botText(`打开 BOT ${bot.name}`, `Open BOT ${bot.name}`)}
                    onPress={() => openBot(bot.id)}
                    accessibilityState={{ selected: selection?.botId === bot.id }}
                    style={[
                      styles.desktopSidebarRow,
                      selection?.botId === bot.id && { backgroundColor: theme.backgroundSelected },
                    ]}
                  >
                    <BotAvatar bot={bot} size={29} />
                    <Text numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
                      {bot.name}
                    </Text>
                  </Pressable>
                ))}
              </>
            )}
          </ScrollView>
        )}
      >
        {selectedContent ?? detailContent ?? (
          <ScrollView
            style={{ flex: 1, minWidth: 0 }}
            contentContainerStyle={styles.desktopContent}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.desktopMainHeader}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text accessibilityRole="header" style={styles.desktopTitle}>
                  BOT
                </Text>
                <Text style={styles.desktopMeta}>
                  {botText("可复用的角色与会话能力", "Reusable roles and session capabilities")}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={botText("新建 BOT 角色", "New BOT role")}
                onPress={createBot}
                style={styles.desktopCreate}
              >
                <Icon name="newThread" size={17} tintColor={theme.accent} />
                <Text style={{ color: theme.accent }}>{botText("新建", "New")}</Text>
              </Pressable>
            </View>
            {!paired && (
              <Text style={styles.desktopMeta}>
                {botText("连接 Mac Relay 后可使用 BOT", "Connect to Mac Relay to use BOTs")}
              </Text>
            )}
            {botsQuery.isLoading && <ActivityIndicator color={theme.powerBlue} />}
            {botsQuery.error && (
              <Pressable onPress={() => void botsQuery.refetch()}>
                <Text style={styles.error}>
                  {botError(botsQuery.error)} · {botText("点击重试", "Tap to retry")}
                </Text>
              </Pressable>
            )}
            <Text style={styles.sectionTitle}>
              {botText("BOT 角色", "BOT roles")} · {visibleBots.length}
            </Text>
            {renderGrid(visibleBots)}
            {!visibleBots.length && (
              <Text style={styles.empty}>
                {term
                  ? botText("没有匹配的 BOT", "No matching BOTs")
                  : botText("还没有 BOT", "No BOTs yet")}
              </Text>
            )}
            {archivedBots.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>
                  {botText("已归档", "Archived")} · {archivedBots.length}
                </Text>
                {renderGrid(archivedBots, true)}
              </>
            )}
          </ScrollView>
        )}
      </DesktopWorkspaceShell>
    );
  }

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={[styles.screen, { backgroundColor: theme.background }]}
    >
      <SearchableListHeader
        title="BOT"
        searchOpen={searchOpen}
        query={search}
        searchLabel={botText("搜索机器人", "Search BOTs")}
        closeLabel={botText("关闭搜索", "Close search")}
        clearLabel={botText("清除搜索", "Clear search")}
        onToggleSearch={toggleSearch}
        onChangeQuery={setSearch}
        rightAction={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={botText("新建机器人", "Create a BOT")}
            onPress={() => {
              Keyboard.dismiss();
              router.push("/bot/new");
            }}
            style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
          >
            <Icon name="newThread" size={23} tintColor={theme.powerBlue} />
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!paired ? (
          <Text style={[styles.empty, { color: theme.textSecondary }]}>
            {botText("连接 Mac Relay 后可使用 BOT", "Connect to Mac Relay to use BOTs")}
          </Text>
        ) : null}
        {botsQuery.isLoading ? <ActivityIndicator color={theme.powerBlue} /> : null}
        {botsQuery.error ? (
          <Pressable
            onPress={() => {
              void botsQuery.refetch();
            }}
          >
            <Text style={styles.error}>
              {botError(botsQuery.error)} · {botText("点击重试", "Tap to retry")}
            </Text>
          </Pressable>
        ) : null}
        {visibleBots.map((bot) => (
          <BotRow
            key={bot.id}
            compact
            title={bot.name}
            subtitle={botHomeSummary(bot.instructions)}
            leading={<BotAvatar bot={bot} size={38} />}
            trailing={
              bot.runtimeState === "queued" || bot.runtimeState === "running" ? (
                <View style={styles.statusTrailing}>
                  <View
                    style={[
                      styles.statusBadge,
                      {
                        backgroundColor:
                          bot.runtimeState === "running" ? theme.successSoft : theme.warningSoft,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        { color: bot.runtimeState === "running" ? theme.success : theme.warning },
                      ]}
                    >
                      {bot.runtimeState === "running"
                        ? botText("执行中", "Running")
                        : botText("排队中", "Queued")}
                    </Text>
                  </View>
                  <Icon name="chevronRight" size={17} tintColor={theme.textSecondary} />
                </View>
              ) : undefined
            }
            onPress={() => openBot(bot.id)}
          />
        ))}
        {!visibleBots.length ? (
          <Text style={[styles.empty, { color: theme.textSecondary }]}>
            {term
              ? botText("没有匹配的 BOT", "No matching BOTs")
              : botText("还没有 BOT", "No BOTs yet")}
          </Text>
        ) : null}
        {archivedBots.length ? (
          <>
            <View style={styles.section}>
              <Text
                accessibilityRole="header"
                style={[styles.sectionTitle, { color: theme.textSecondaryStrong }]}
              >
                {botText("已归档", "Archived")}
              </Text>
            </View>
            {archivedBots.map((bot) => (
              <BotRow
                key={bot.id}
                compact
                title={bot.name}
                subtitle={botText("查看历史或恢复", "View history or restore")}
                leading={<BotAvatar bot={bot} size={38} />}
                onPress={() => router.push({ pathname: "/bot/[botId]", params: { botId: bot.id } })}
              />
            ))}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create((theme) => ({
  screen: { flex: 1 },
  desktopIconButton: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  desktopSidebarContent: { flexGrow: 1, padding: 10, gap: 6 },
  desktopSidebarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    minHeight: 40,
    borderRadius: 7,
    padding: 8,
  },
  desktopSearchInput: {
    minHeight: 36,
    borderRadius: 7,
    backgroundColor: theme.backgroundElement,
    paddingHorizontal: 10,
    color: theme.text,
  },
  desktopContent: { padding: 24, gap: 16 },
  desktopMainHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.borderSubtle,
  },
  desktopTitle: { fontSize: 23, fontWeight: "700" },
  desktopCreate: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderRadius: 8,
    padding: 10,
    backgroundColor: theme.backgroundElement,
  },
  desktopGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  desktopCard: {
    flexBasis: 280,
    flexGrow: 1,
    maxWidth: 420,
    minHeight: 142,
    backgroundColor: theme.backgroundElement,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.borderSubtle,
    borderRadius: 12,
    padding: 14,
    gap: 12,
  },
  desktopCardHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  desktopCardTitle: { fontSize: 15, fontFamily: Fonts.sansSemiBold },
  desktopSummary: { flex: 1, color: theme.textSecondary, fontSize: 13 },
  desktopMeta: { color: theme.textSecondary, fontSize: 12 },
  desktopCardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },

  addButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.backgroundElement,
  },
  content: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 28, gap: 6 },
  pressed: { opacity: 0.64, transform: [{ scale: 0.96 }] },
  section: { paddingTop: 14, paddingBottom: 2 },
  sectionTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 14 },
  statusTrailing: { flexDirection: "row", alignItems: "center", gap: 7 },
  statusBadge: { borderRadius: 7, paddingHorizontal: 7, paddingVertical: 4 },
  statusText: { fontFamily: Fonts.sansMedium, fontSize: 10 },
  empty: { fontSize: 13, paddingVertical: 16 },
  error: { color: theme.danger, fontSize: 13, paddingVertical: 12 },
}));
