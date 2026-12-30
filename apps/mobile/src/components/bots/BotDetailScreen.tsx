import { BotWorkflowReferences } from "./BotWorkflowReferences";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Bot } from "codex-relay/api-schema";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import { WorkspaceMarkdownPreview } from "@/components/chat/workspace-preview/WorkspaceMarkdownPreview";
import { Text } from "@/components/ui/text";
import { Fonts } from "@/constants/theme";
import { workspaceName } from "@/lib/workspace-name";
import { useTheme } from "@/hooks/use-theme";
import { Alert } from "@/lib/platform-alert";
import {
  archiveBot as rawArchiveBot,
  restoreBot as rawRestoreBot,
  getCodexRelayCacheIdentity,
  listBotsIncludingArchived as rawListBots,
  listBotConversations as rawListBotConversations,
} from "@/lib/codex-relay-api";

import { BotAvatar, BotPage, BotPrimaryButton, BotRow, botError, botText } from "./bot-ui";

const runtimeLabel = (mode: Bot["runtimeMode"]) =>
  ({
    default: botText("默认", "Default"),
    "on-request": botText("按需批准", "Ask when needed"),
    auto: botText("自动", "Automatic"),
    "full-access": botText("完整访问", "Full access"),
  })[mode];

export function BotDetailScreen({ botId }: { botId: string }) {
  const { archiveBot, restoreBot, listBots, listBotConversations } = useComputerOperations({
    archiveBot: rawArchiveBot,
    restoreBot: rawRestoreBot,
    listBots: rawListBots,
    listBotConversations: rawListBotConversations,
  });

  const theme = useTheme();
  const queryClient = useQueryClient();
  const serverUrl = getCodexRelayCacheIdentity();
  const botsQuery = useQuery({
    queryKey: ["bots", serverUrl, "including-archived"],
    queryFn: listBots,
  });
  const [busy, setBusy] = useState(false);
  const [referencesOpen, setReferencesOpen] = useState(false);
  const bot = botsQuery.data?.find((item) => item.id === botId);

  const sessionsQuery = useQuery({
    queryKey: ["bot-conversations", serverUrl],
    queryFn: listBotConversations,
    enabled: !!bot,
  });
  const independentSessions = (sessionsQuery.data ?? [])
    .filter((c) => c.kind === "direct" && c.botId === botId && !c.workflow)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  function confirmArchiveState() {
    if (!bot || busy) return;
    const restoring = Boolean(bot.archivedAt);
    Alert.alert(
      restoring ? botText("恢复 BOT", "Restore BOT") : botText("归档 BOT", "Archive BOT"),
      restoring
        ? botText("恢复后可创建新会话。", "This BOT can create new sessions again.")
        : botText(
            "归档后不能创建或继续新任务，已有会话和历史保留。",
            "New work is disabled while existing sessions and history remain available.",
          ),
      [
        { text: botText("取消", "Cancel"), style: "cancel" },
        {
          text: restoring ? botText("恢复", "Restore") : botText("归档", "Archive"),
          onPress: () => {
            void (async () => {
              setBusy(true);
              try {
                await (restoring ? restoreBot(bot.id) : archiveBot(bot.id));
                await queryClient.invalidateQueries({ queryKey: ["bots", serverUrl] });
              } catch (error) {
                Alert.alert(botText("操作失败", "Operation failed"), botError(error));
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ],
    );
  }

  return (
    <BotPage
      title={botText("BOT 详情", "BOT profile")}
      action={
        bot && !bot.archivedAt ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={botText("编辑 BOT", "Edit BOT")}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => router.push({ pathname: "/bot/[botId]/edit", params: { botId } })}
            style={styles.editButton}
          >
            <Text style={[styles.editText, { color: theme.powerBlue }]}>
              {botText("编辑", "Edit")}
            </Text>
          </Pressable>
        ) : null
      }
    >
      {botsQuery.isLoading ? <ActivityIndicator color={theme.powerBlue} /> : null}
      {botsQuery.error ? <Text style={styles.error}>{botError(botsQuery.error)}</Text> : null}
      {!botsQuery.isLoading && !bot ? (
        <Text style={[styles.empty, { color: theme.textSecondary }]}>
          {botText("BOT 不存在或已删除", "BOT is unavailable")}
        </Text>
      ) : null}
      {bot ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <View style={[styles.hero, { backgroundColor: theme.backgroundElement }]}>
            <BotAvatar bot={bot} size={64} />
            <View style={styles.identity}>
              <Text style={[styles.identityLabel, { color: theme.textSecondary }]}>BOT</Text>
              <Text numberOfLines={2} style={[styles.name, { color: theme.text }]}>
                {bot.name}
              </Text>
            </View>
          </View>
          {!bot.archivedAt ? (
            <BotPrimaryButton
              label={botText("新建独立会话", "New independent chat")}
              disabled={busy}
              onPress={() => router.push({ pathname: "/bot/[botId]/new-chat", params: { botId } })}
            />
          ) : null}
          <Text style={[styles.section, { color: theme.textSecondaryStrong }]}>
            {botText("历史会话", "Independent sessions")} · {independentSessions.length}
          </Text>
          {sessionsQuery.isPending ? <ActivityIndicator color={theme.powerBlue} /> : null}
          {sessionsQuery.error ? (
            <Text style={styles.error} onPress={() => void sessionsQuery.refetch()}>
              {botError(sessionsQuery.error)} · {botText("点击重试", "Tap to retry")}
            </Text>
          ) : null}
          {independentSessions.slice(0, 3).map((c) => (
            <BotRow
              key={c.id}
              title={`${workspaceName(c.workspacePath) ?? botText("工作区", "Workspace")} · ${c.name}`}
              subtitle={new Date(c.updatedAt).toLocaleString() + " · " + c.workspacePath}
              onPress={() =>
                router.push({
                  pathname: "/bot-chat/[conversationId]",
                  params: { conversationId: c.id },
                })
              }
            />
          ))}
          {!sessionsQuery.isPending && !sessionsQuery.error && !independentSessions.length ? (
            <Text style={{ color: theme.textSecondary }}>
              {botText("暂无独立会话", "No independent sessions yet")}
            </Text>
          ) : null}
          <BotRow
            title={botText("全部历史", "All History")}
            subtitle={botText("独立及 Workflow 会话", "Independent and Workflow sessions")}
            onPress={() => router.push({ pathname: "/bot/[botId]/history", params: { botId } })}
          />
          <Text style={[styles.section, { color: theme.textSecondaryStrong }]}>
            {botText("角色简介", "About this BOT")}
          </Text>
          <View style={[styles.introCard, { backgroundColor: theme.backgroundElement }]}>
            {bot.instructions.trim() ? (
              <WorkspaceMarkdownPreview markdown={bot.instructions} />
            ) : (
              <Text style={[styles.emptyIntro, { color: theme.textSecondary }]}>
                {botText("尚未设置角色说明", "No role instructions yet")}
              </Text>
            )}
          </View>
          <Text style={[styles.section, { color: theme.textSecondaryStrong }]}>
            {botText("配置", "Configuration")}
          </Text>
          <View style={[styles.infoCard, { backgroundColor: theme.backgroundElement }]}>
            <Info
              label={botText("模型", "Model")}
              value={bot.model ?? botText("跟随默认模型", "Use default model")}
            />
            <Info
              label={botText("推理强度", "Reasoning")}
              value={bot.reasoningEffort ?? botText("默认", "Default")}
            />
            <Info
              label={botText("回复速度", "Speed")}
              value={bot.serviceTier ?? botText("标准", "Standard")}
            />
            <Info
              label={botText("运行权限", "Runtime access")}
              value={runtimeLabel(bot.runtimeMode)}
              last
            />
          </View>
          <Text style={[styles.section, { color: theme.textSecondaryStrong }]}>
            {botText("管理", "Manage")}
          </Text>
          {!bot.archivedAt ? (
            <>
              <BotRow
                title={botText("编辑 BOT", "Edit BOT")}
                onPress={() => router.push({ pathname: "/bot/[botId]/edit", params: { botId } })}
              />
            </>
          ) : (
            <Text>
              {botText(
                "已归档，仅查看历史和配置。",
                "Archived. Historical sessions and configuration remain available.",
              )}
            </Text>
          )}
          <BotRow
            title={botText("记忆", "Memory")}
            subtitle={botText("查看、编辑和追溯来源", "Review, edit, and trace sources")}
            onPress={() => router.push({ pathname: "/bot/[botId]/memory", params: { botId } })}
          />
          <BotRow
            title={botText("关联 Workflow 模板", "Associated Workflow templates")}
            subtitle={botText(
              "查看当前配置及历史发布版本引用",
              "Current definitions and historical published references",
            )}
            onPress={() => setReferencesOpen(!referencesOpen)}
          />
          {referencesOpen ? <BotWorkflowReferences botId={botId} /> : null}
          <BotRow
            title={
              bot.archivedAt
                ? botText("恢复 BOT", "Restore BOT")
                : botText("归档 BOT", "Archive BOT")
            }
            disabled={busy}
            onPress={confirmArchiveState}
          />
        </ScrollView>
      ) : null}
    </BotPage>
  );
}

function Info({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.infoRow,
        last
          ? null
          : {
              borderBottomColor: theme.backgroundSelected,
              borderBottomWidth: StyleSheet.hairlineWidth,
            },
      ]}
    >
      <Text style={[styles.infoLabel, { color: theme.textSecondary }]}>{label}</Text>
      <Text numberOfLines={2} style={[styles.infoValue, { color: theme.text }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 40, gap: 10 },
  hero: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 18,
    padding: 16,
    gap: 16,
    marginBottom: 2,
  },
  identity: { flex: 1, minWidth: 0, gap: 3 },
  identityLabel: { fontSize: 11, lineHeight: 16, fontWeight: "600", letterSpacing: 1 },
  name: { fontFamily: Fonts.sansBold, fontSize: 24, lineHeight: 32, fontWeight: "700" },
  introCard: { borderRadius: 16, padding: 16 },
  emptyIntro: { fontSize: 14, lineHeight: 21 },
  editButton: { minWidth: 44, minHeight: 44, alignItems: "flex-end", justifyContent: "center" },
  editText: { fontFamily: Fonts.sansSemiBold, fontSize: 15, fontWeight: "600" },
  section: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13,
    fontWeight: "600",
    marginTop: 18,
    marginBottom: 2,
  },
  infoCard: { borderRadius: 14, paddingHorizontal: 14 },
  infoRow: {
    minHeight: 47,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
  },
  infoLabel: { fontSize: 13 },
  infoValue: { fontFamily: Fonts.sansMedium, fontSize: 13, textAlign: "right", flex: 1 },
  delete: { color: theme.danger, fontSize: 14, alignSelf: "center", marginTop: 30, padding: 12 },
  error: { color: theme.danger, padding: 20 },
  empty: { padding: 20 },
}));
