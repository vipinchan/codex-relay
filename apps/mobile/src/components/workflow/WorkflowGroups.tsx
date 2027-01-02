import { WorkflowVersionReferences } from "./WorkflowVersionReferences";
import { workflowTemplateMatchesFilter, type WorkflowTemplateFilter } from "./workflow-run-filter";
import { exportTemplateJson } from "./template-file-io";
import { Alert } from "@/lib/platform-alert";
import { WorkflowPreflightReview } from "./WorkflowPreflightReview";
import type { WorkflowPreflightResponse } from "codex-relay/api-schema";
import * as Clipboard from "expo-clipboard";
import { WorkflowTemplateImport } from "./WorkflowTemplateImport";
import { encodePortableTemplate } from "./workflow-portable-template";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDesktopPaneRouter } from "@/components/chat/desktop-pane-router";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { BotPage, BotPrimaryButton, BotRow, botError, botText } from "@/components/bots/bot-ui";
import { useDesktopNavigation } from "@/components/chat/desktop-navigation-context";
import { DesktopWorkflowTable } from "./DesktopWorkflowTable";
import { WorkflowSectionHeading } from "./WorkflowSectionHeading";
import { WorkflowEmptyState } from "./WorkflowEmptyState";
import { NewChatWorkspaceScreen } from "@/components/chat/NewChatWorkspaceScreen";
import { Text } from "@/components/ui/text";
import { Icon } from "@/components/ui/icon";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useTheme } from "@/hooks/use-theme";
import {
  createUuidV4,
  createWorkflowGroupInstance,
  checkWorkflowPreflight,
  listWorkflowGroupTemplates,
  listWorkflowTemplateVersions,
  getWorkflowGroupTemplate,
  createWorkflowGroupTemplate,
  editWorkflowGroupTemplate,
  publishWorkflowGroupTemplate,
  archiveWorkflowGroupTemplate,
  deleteWorkflowTemplateDraft,
  getCodexRelayCacheIdentity,
  listBotConversations,
  listBots,
} from "@/lib/codex-relay-api";

export function WorkflowGroups({
  paired,
  term,
  collapsed = false,
  onToggleCollapse = () => {},
}: {
  paired: boolean;
  term: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  const router = useDesktopPaneRouter();
  const server = getCodexRelayCacheIdentity();
  const theme = useTheme();
  const desktop = useDesktopNavigation();
  const ops = useComputerOperations({ listBotConversations, listBots });
  const groups = useQuery({
    queryKey: ["bot-conversations", server],
    queryFn: ops.listBotConversations,
    enabled: paired,
  });
  const bots = useQuery({ queryKey: ["bots", server], queryFn: ops.listBots, enabled: paired });
  const rows = (groups.data ?? []).filter(
    (g) =>
      g.kind === "group" &&
      [
        g.name,
        g.workspacePath,
        ...g.botIds.map((id) => bots.data?.find((b) => b.id === id)?.name ?? ""),
      ]
        .join(" ")
        .toLocaleLowerCase()
        .includes(term),
  );
  return (
    <View style={{ gap: 10, marginTop: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <WorkflowSectionHeading
          title={botText("群组协作实例", "Group collaboration instances")}
          count={rows.length}
          collapsed={collapsed}
          searchActive={!!term}
          onToggle={onToggleCollapse}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={botText("新建 Group 实例", "New Group instance")}
          disabled={!paired}
          onPress={() => router.push("/workflow-group/new")}
          style={{ padding: 8 }}
        >
          <Text style={{ color: theme.accent, fontWeight: "600", opacity: paired ? 1 : 0.45 }}>
            ＋ {botText("新建", "New")}
          </Text>
        </Pressable>
      </View>
      {groups.error ? (
        <Text onPress={() => void groups.refetch()} style={{ color: theme.danger }}>
          {botError(groups.error)}
        </Text>
      ) : null}
      {!collapsed &&
        (desktop ? (
          <DesktopWorkflowTable
            columns={[
              { title: botText("群组名称", "Group"), weight: 1.7 },
              { title: botText("工作区", "Workspace"), weight: 2.6 },
              { title: botText("成员", "Members"), weight: 1.4 },
              { title: botText("版本", "Version"), weight: 0.8 },
            ]}
            rows={rows.map((g) => ({
              id: g.id,
              cells: [
                g.name,
                g.workspacePath,
                g.botIds
                  .map((id) => bots.data?.find((b) => b.id === id)?.name)
                  .filter(Boolean)
                  .join(" · ") || g.botIds.length + " BOT",
                g.groupTemplate
                  ? "v" + g.groupTemplate.templateVersion
                  : botText("既有群聊", "Existing group"),
              ],
              onOpen: () =>
                router.push({
                  pathname: "/bot-chat/[conversationId]",
                  params: { conversationId: g.id },
                }),
            }))}
          />
        ) : (
          rows.map((g) => (
            <Pressable
              key={g.id}
              accessibilityRole="button"
              accessibilityLabel={g.name}
              onPress={() =>
                router.push({
                  pathname: "/bot-chat/[conversationId]",
                  params: { conversationId: g.id },
                })
              }
              style={{
                backgroundColor: theme.backgroundElement,
                borderRadius: 14,
                padding: 14,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              }}
            >
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: theme.backgroundSelected,
                }}
              >
                <Text style={{ color: theme.accent, fontWeight: "700", fontSize: 19 }}>#</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "600" }}>
                  {g.name}
                </Text>
                <Text numberOfLines={2} style={{ fontSize: 12, color: theme.textSecondary }}>
                  {botText("群组协作", "Group collaboration")} · {g.workspacePath}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 12, color: theme.textSecondary }}>
                  {[
                    g.groupTemplate
                      ? "v" + g.groupTemplate.templateVersion
                      : botText("既有群聊", "Existing group"),
                    ...g.botIds
                      .map((id) => bots.data?.find((b) => b.id === id)?.name)
                      .filter(Boolean),
                  ].join(" · ")}
                </Text>
              </View>
              <Icon name="chevronRight" size={16} tintColor={theme.textSecondary} />
            </Pressable>
          ))
        ))}
      {!collapsed && paired && !groups.isLoading && !groups.error && !rows.length ? (
        <WorkflowEmptyState>
          {term
            ? botText("暂无匹配 Group 实例", "No matching Group instances")
            : botText("暂无 Group 实例", "No Group instances")}
        </WorkflowEmptyState>
      ) : null}
    </View>
  );
}
export function WorkflowGroupTemplates({
  paired,
  term,
  filter = "all",
  collapsed = false,
  onToggleCollapse = () => {},
}: {
  paired: boolean;
  term: string;
  filter?: WorkflowTemplateFilter;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  const router = useDesktopPaneRouter();
  const server = getCodexRelayCacheIdentity();
  const theme = useTheme();
  const ops = useComputerOperations({ listWorkflowGroupTemplates });
  const q = useQuery({
    queryKey: ["workflow-group-templates", server],
    queryFn: ops.listWorkflowGroupTemplates,
    enabled: paired,
  });
  const visible = (q.data ?? []).filter(
    (t) => t.name.toLocaleLowerCase().includes(term) && workflowTemplateMatchesFilter(t, filter),
  );
  return (
    <View style={{ gap: 10, marginTop: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <WorkflowSectionHeading
          title={botText("Group · 群组模板", "Group · Templates")}
          count={visible.length}
          collapsed={collapsed}
          searchActive={!!term}
          onToggle={onToggleCollapse}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={botText("新建 Group 模板", "New Group template")}
          disabled={!paired}
          onPress={() => router.push("/workflow-group/template")}
          style={{ padding: 8 }}
        >
          <Text style={{ color: theme.accent, fontWeight: "600", opacity: paired ? 1 : 0.45 }}>
            ＋ {botText("新建", "New")}
          </Text>
        </Pressable>
      </View>
      {q.error ? (
        <Text onPress={() => void q.refetch()} style={{ color: theme.danger }}>
          {botError(q.error)}
        </Text>
      ) : null}
      {!collapsed &&
        visible.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityLabel={t.name}
            onPress={() =>
              router.push({ pathname: "/workflow-group/template", params: { id: t.id } })
            }
            style={{
              backgroundColor: theme.backgroundElement,
              borderRadius: 14,
              padding: 14,
              gap: 10,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  justifyContent: "center",
                  alignItems: "center",
                  backgroundColor: theme.backgroundSelected,
                }}
              >
                <Text style={{ color: theme.accent, fontSize: 19, fontWeight: "700" }}>#</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "600" }}>
                  {t.name}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 12, color: theme.textSecondary }}>
                  {t.publishedVersion ? "v" + t.publishedVersion + " · " : ""}Group ·{" "}
                  {t.botIds.length} BOT
                </Text>
              </View>
              <Text
                style={{
                  color: t.publishedVersion && !t.archivedAt ? theme.accent : theme.textSecondary,
                  fontSize: 12,
                  fontWeight: "600",
                  paddingVertical: 4,
                  paddingHorizontal: 8,
                  borderRadius: 8,
                  backgroundColor: theme.backgroundSelected,
                }}
              >
                {t.archivedAt
                  ? botText("已归档", "Archived")
                  : t.publishedVersion
                    ? botText("已发布", "Published")
                    : botText("草稿", "Draft")}
              </Text>
              <Icon name="chevronRight" size={16} tintColor={theme.textSecondary} />
            </View>
            {t.description ? (
              <Text numberOfLines={2} style={{ fontSize: 12, color: theme.textSecondary }}>
                {t.description}
              </Text>
            ) : null}
          </Pressable>
        ))}
      {!collapsed && paired && !q.isLoading && !q.error && !visible.length ? (
        <WorkflowEmptyState>
          {term || filter !== "all"
            ? botText("暂无匹配 Group 模板", "No matching Group templates")
            : botText("暂无 Group 模板", "No Group templates")}
        </WorkflowEmptyState>
      ) : null}
    </View>
  );
}
export function WorkflowGroupTemplateEditor({ id }: { id?: string }) {
  const router = useDesktopPaneRouter();
  const server = getCodexRelayCacheIdentity(),
    theme = useTheme(),
    qc = useQueryClient();
  const ops = useComputerOperations({
    listBots,
    listWorkflowTemplateVersions,
    getWorkflowGroupTemplate,
    createWorkflowGroupTemplate,
    editWorkflowGroupTemplate,
    publishWorkflowGroupTemplate,
    archiveWorkflowGroupTemplate,
    deleteWorkflowTemplateDraft,
  });
  const bots = useQuery({ queryKey: ["bots", server], queryFn: ops.listBots });
  const q = useQuery({
    queryKey: ["workflow-group-template", server, id],
    queryFn: () => ops.getWorkflowGroupTemplate(id!),
    enabled: !!id,
  });
  const versions = useQuery({
    queryKey: ["workflow-template-versions", server, id],
    queryFn: () => ops.listWorkflowTemplateVersions(id!),
    enabled: !!id && !!q.data?.publishedVersion,
  });
  const [name, setName] = useState(""),
    [description, setDescription] = useState(""),
    [members, setMembers] = useState<string[]>([]),
    [defaultBotId, setDefaultBotId] = useState("");
  const [section, setSection] = useState<"detail" | "edit" | "history">(id ? "detail" : "edit");
  const [rev, setRev] = useState<number>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const requestId = useRef(createUuidV4()),
    loaded = useRef<string | undefined>(undefined);
  const archived = !!q.data?.archivedAt;
  const copyId = useRef(createUuidV4());
  useEffect(() => {
    if (q.data && loaded.current !== q.data.id) {
      loaded.current = q.data.id;
      setSection("detail");
      setName(q.data.name);
      setDescription(q.data.description ?? "");
      setMembers(q.data.botIds);
      setDefaultBotId(q.data.defaultBotId);
      setRev(q.data.revision);
    }
  }, [q.data]);
  const dirty =
    !!q.data &&
    (q.data.name !== name ||
      (q.data.description ?? "") !== description ||
      JSON.stringify(q.data.botIds) !== JSON.stringify(members) ||
      q.data.defaultBotId !== defaultBotId);
  function toggle(id: string) {
    const next = members.includes(id) ? members.filter((x) => x !== id) : [...members, id];
    setMembers(next);
    if (!next.includes(defaultBotId)) setDefaultBotId(next[0] ?? "");
  }
  function move(i: number, delta: number) {
    const to = i + delta;
    if (to < 0 || to >= members.length) return;
    const next = [...members];
    [next[i], next[to]] = [next[to], next[i]];
    setMembers(next);
  }
  async function action(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ["workflow-group-templates", server] });
      await qc.invalidateQueries({ queryKey: ["workflow-group-template", server, id] });
      await qc.invalidateQueries({ queryKey: ["workflow-template-versions", server, id] });
    } catch (e) {
      setError(botError(e));
    } finally {
      setBusy(false);
    }
  }
  const values = { name: name.trim(), description, botIds: members, defaultBotId };
  const localBots = new Set((bots.data ?? []).filter((b) => !b.archivedAt).map((b) => b.id));
  const missingRoles = members.some((m) => !localBots.has(m));
  return (
    <BotPage
      title={
        section === "history"
          ? botText("版本历史", "Version history")
          : section === "edit"
            ? id
              ? botText("编辑群组模板", "Edit Group template")
              : botText("新建 Group 模板", "New Group template")
            : botText("Group 模板", "Group template")
      }
      onBack={() => (id && section !== "detail" ? setSection("detail") : router.back())}
    >
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        {error || q.error || bots.error ? (
          <Text style={{ color: theme.danger }}>{error || botError(q.error || bots.error)}</Text>
        ) : null}
        {id && q.data && section === "detail" ? (
          <>
            <View
              style={{
                backgroundColor: theme.backgroundElement,
                borderRadius: 14,
                padding: 14,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: theme.textSecondary }}>
                  Group · {botText("自由协作", "Collaboration")}
                </Text>
                <Text
                  style={{
                    color: archived ? theme.textSecondary : theme.accent,
                    fontWeight: "600",
                  }}
                >
                  {archived
                    ? botText("已归档", "Archived")
                    : q.data.publishedVersion
                      ? botText("已发布", "Published")
                      : botText("草稿", "Draft")}
                </Text>
              </View>
              <Text style={{ fontWeight: "700", fontSize: 22 }}>{q.data.name}</Text>
              {q.data.description ? (
                <Text style={{ color: theme.textSecondary }}>{q.data.description}</Text>
              ) : null}
              <Text>
                {botText("当前发布版本", "Published version")} ·{" "}
                {q.data.publishedVersion
                  ? "v" + q.data.publishedVersion
                  : botText("尚未发布", "Unpublished")}
              </Text>
              <Text>
                {botText("成员", "Members")} ·{" "}
                {q.data.botIds
                  .map((b) => bots.data?.find((x) => x.id === b)?.name ?? b)
                  .join(" · ")}
              </Text>
              {!archived && q.data.publishedVersion ? (
                <BotPrimaryButton
                  label={botText("创建 Group 实例", "Create Group instance")}
                  disabled={busy}
                  onPress={() =>
                    router.push({ pathname: "/workflow-group/new", params: { templateId: id } })
                  }
                />
              ) : null}
              {!archived ? (
                <BotRow
                  title={
                    q.data.publishedVersion
                      ? botText("创建新版本", "Create new version")
                      : botText("编辑草稿", "Edit draft")
                  }
                  disabled={busy}
                  onPress={() => setSection("edit")}
                />
              ) : null}
              <BotRow
                title={botText("版本历史", "Version history")}
                onPress={() => setSection("history")}
              />
            </View>
            <Text style={{ fontSize: 16, fontWeight: "600" }}>
              {botText(
                "有序成员及默认 BOT（已保存配置）",
                "Ordered members and default BOT (saved configuration)",
              )}
            </Text>
            {q.data.botIds.map((b, i) => (
              <View
                key={b}
                style={{
                  padding: 12,
                  borderRadius: 12,
                  backgroundColor: theme.backgroundElement,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <Text style={{ color: theme.textSecondary }}>{i + 1}</Text>
                <Text style={{ flex: 1, fontWeight: "600" }}>
                  {bots.data?.find((x) => x.id === b)?.name ?? b}
                </Text>
                {q.data?.defaultBotId === b ? (
                  <Text style={{ color: theme.accent }}>{botText("默认", "Default")}</Text>
                ) : null}
              </View>
            ))}
            <Text style={{ color: theme.textSecondary }}>
              {botText(
                "群组由用户发起，支持默认 BOT、@指定、@全部，不设置 Pipeline 门禁。",
                "User-initiated collaboration with default BOT, mentions and @all; no Pipeline gates.",
              )}
            </Text>
          </>
        ) : null}
        {!id ? (
          <WorkflowTemplateImport
            kind="group"
            onImport={(data) => {
              if (data.kind === "group") {
                setName(data.name);
                setDescription(data.description ?? "");
                setMembers(data.config.botIds);
                setDefaultBotId(data.config.defaultBotId);
              }
            }}
          />
        ) : null}
        {id && q.data && section === "detail" ? (
          <BotRow
            title={botText("复制为新模板草稿", "Duplicate as new draft")}
            disabled={busy}
            onPress={() =>
              void action(async () => {
                const source = q.data!;
                const copy = await ops.createWorkflowGroupTemplate({
                  requestId: copyId.current,
                  name: source.name.slice(0, 100) + botText("（副本）", " (copy)"),
                  description: source.description,
                  botIds: source.botIds,
                  defaultBotId: source.defaultBotId,
                });
                copyId.current = createUuidV4();
                router.replace({ pathname: "/workflow-group/template", params: { id: copy.id } });
              })
            }
          />
        ) : null}
        {id && q.data && section === "history" ? (
          <BotRow
            title={botText("复制草稿 JSON", "Copy draft JSON")}
            onPress={() =>
              void action(async () => {
                await Clipboard.setStringAsync(
                  encodePortableTemplate({
                    format: "relay-workflow-template-v1",
                    kind: "group",
                    name: q.data!.name,
                    description: q.data!.description,
                    config: { botIds: q.data!.botIds, defaultBotId: q.data!.defaultBotId },
                  }),
                );
              })
            }
          />
        ) : null}
        {id && q.data && section === "history" ? (
          <BotRow
            title={botText("导出草稿 JSON 文件", "Export draft JSON file")}
            onPress={() =>
              void action(() =>
                exportTemplateJson(
                  encodePortableTemplate({
                    format: "relay-workflow-template-v1",
                    kind: "group",
                    name: q.data!.name,
                    description: q.data!.description,
                    config: { botIds: q.data!.botIds, defaultBotId: q.data!.defaultBotId },
                  }),
                ),
              )
            }
          />
        ) : null}
        {section === "history"
          ? versions.data
              ?.filter((v) => v.kind === "group")
              .map((v) => (
                <View key={v.version} style={{ gap: 4 }}>
                  <BotRow
                    title={"v" + v.version + " · " + v.name}
                    subtitle={
                      (v.description ? v.description + " · " : "") +
                      botText("复制已发布版本 JSON", "Copy published version JSON")
                    }
                    onPress={() =>
                      void action(async () => {
                        await Clipboard.setStringAsync(
                          encodePortableTemplate({
                            format: "relay-workflow-template-v1",
                            kind: "group",
                            name: v.name,
                            description: v.description,
                            config: v.config,
                          }),
                        );
                      })
                    }
                  />
                  <BotRow
                    title={botText("导出此版本 JSON 文件", "Export JSON file for this version")}
                    onPress={() =>
                      void action(() =>
                        exportTemplateJson(
                          encodePortableTemplate({
                            format: "relay-workflow-template-v1",
                            kind: "group",
                            name: v.name,
                            description: v.description,
                            config: v.config,
                          }),
                        ),
                      )
                    }
                  />
                  {id ? <WorkflowVersionReferences templateId={id} version={v.version} /> : null}
                </View>
              ))
          : null}
        {section === "edit" ? (
          <>
            {missingRoles ? (
              <Text style={{ color: theme.danger }}>
                {botText(
                  "部分 BOT 不在本机或已归档，请移除并选择对应角色。",
                  "Some BOTs are missing or archived; remove and remap them.",
                )}
              </Text>
            ) : null}
            <Text>{botText("模板名称", "Template name")}</Text>
            <TextInput
              accessibilityLabel="Group 模板名称"
              value={name}
              editable={!busy && !archived}
              onChangeText={setName}
              style={{
                minHeight: 44,
                padding: 10,
                borderRadius: 8,
                color: theme.text,
                backgroundColor: theme.backgroundElement,
              }}
            />
            <Text>{botText("群组目标与协作约定", "Group goal and collaboration rules")}</Text>
            <TextInput
              accessibilityLabel={botText(
                "群组目标与协作约定",
                "Group goal and collaboration rules",
              )}
              editable={!busy && !archived}
              value={description}
              onChangeText={setDescription}
              multiline
              maxLength={2000}
              style={{
                minHeight: 44,
                padding: 10,
                borderRadius: 8,
                color: theme.text,
                backgroundColor: theme.backgroundElement,
              }}
            />
            <View
              style={{
                gap: 6,
                padding: 12,
                borderRadius: 8,
                backgroundColor: theme.backgroundElement,
              }}
            >
              <Text style={{ fontWeight: "600" }}>
                {botText("协作执行", "Collaboration execution")}
              </Text>
              <Text style={{ color: theme.textSecondary }}>
                {botText(
                  "用户驱动：默认回复 / @指定成员 / @全部成员。成员按顺序执行，不自动轮转，不设置 Pipeline 阶段门禁。",
                  "User-driven: default reply / @selected members / @all members. Members execute in order, without automatic turns or Pipeline stage gates.",
                )}
              </Text>
            </View>
            <Text>{botText("选择成员", "Select members")}</Text>
            {(bots.data ?? [])
              .filter((b) => !b.archivedAt || members.includes(b.id))
              .map((b) => (
                <BotRow
                  key={b.id}
                  disabled={busy || archived || !!b.archivedAt}
                  title={(members.includes(b.id) ? "✓ " : "") + b.name}
                  onPress={() => toggle(b.id)}
                />
              ))}
            <Text>{botText("成员顺序和默认回复", "Member order and default reply")}</Text>
            {members.map((m, i) => (
              <View key={m} style={{ gap: 5 }}>
                <BotRow
                  disabled={busy || archived}
                  title={
                    (defaultBotId === m ? "✓ " : "") +
                    (bots.data?.find((b) => b.id === m)?.name ?? m)
                  }
                  onPress={() => setDefaultBotId(m)}
                />
                {!archived ? (
                  <View style={{ flexDirection: "row", gap: 20 }}>
                    <Text onPress={() => move(i, -1)}>{botText("上移", "Move up")}</Text>
                    <Text onPress={() => move(i, 1)}>{botText("下移", "Move down")}</Text>
                    <Text onPress={() => toggle(m)} style={{ color: theme.danger }}>
                      {botText("移除", "Remove")}
                    </Text>
                  </View>
                ) : null}
              </View>
            ))}
          </>
        ) : null}
        {!archived && section !== "history" ? (
          <>
            {section === "edit" ? (
              <BotPrimaryButton
                disabled={
                  busy ||
                  missingRoles ||
                  !values.name ||
                  !members.length ||
                  !members.includes(defaultBotId) ||
                  (!!id && !rev)
                }
                label={botText("保存草稿", "Save draft")}
                onPress={() =>
                  void action(async () => {
                    if (id) {
                      const t = await ops.editWorkflowGroupTemplate(id, {
                        ...values,
                        expectedRevision: rev!,
                      });
                      setRev(t.revision);
                      setSection("detail");
                    } else {
                      const t = await ops.createWorkflowGroupTemplate({
                        ...values,
                        requestId: requestId.current,
                      });
                      router.replace({
                        pathname: "/workflow-group/template",
                        params: { id: t.id },
                      });
                    }
                  })
                }
              />
            ) : null}
            {section === "detail" && id && rev ? (
              <>
                <BotRow
                  disabled={busy || dirty}
                  title={botText("发布已保存版本", "Publish saved draft")}
                  onPress={() =>
                    void action(async () => {
                      const t = await ops.publishWorkflowGroupTemplate(id, rev);
                      setRev(t.revision);
                    })
                  }
                />
                {q.data?.publishedVersion === null ? (
                  <BotRow
                    title={botText("删除未发布草稿", "Delete unpublished draft")}
                    disabled={busy}
                    onPress={() =>
                      Alert.alert(
                        botText("删除草稿", "Delete draft"),
                        botText(
                          "仅删除此未发布草稿，不会删除任何会话、实例或成果。",
                          "Only this unpublished draft is removed; sessions, runs and artifacts are untouched.",
                        ),
                        [
                          { text: botText("取消", "Cancel"), style: "cancel" },
                          {
                            text: botText("删除", "Delete"),
                            style: "destructive",
                            onPress: () =>
                              void action(async () => {
                                await ops.deleteWorkflowTemplateDraft(id, rev, "group");
                                router.back();
                              }),
                          },
                        ],
                      )
                    }
                  />
                ) : null}
                <BotRow
                  disabled={busy}
                  title={botText("归档模板", "Archive template")}
                  onPress={() =>
                    void action(async () => {
                      await ops.archiveWorkflowGroupTemplate(id, rev);
                    })
                  }
                />
              </>
            ) : null}
          </>
        ) : archived && section === "detail" ? (
          <Text>{botText("已归档", "Archived")}</Text>
        ) : null}
      </ScrollView>
    </BotPage>
  );
}
export function WorkflowGroupCreator({ templateId }: { templateId?: string }) {
  const router = useDesktopPaneRouter();
  const server = getCodexRelayCacheIdentity(),
    theme = useTheme(),
    qc = useQueryClient();
  const ops = useComputerOperations({
    listWorkflowGroupTemplates,
    listWorkflowTemplateVersions,
    listBots,
    createWorkflowGroupInstance,
    checkWorkflowPreflight,
  });
  const q = useQuery({
    queryKey: ["workflow-group-templates", server],
    queryFn: ops.listWorkflowGroupTemplates,
  });
  const bots = useQuery({ queryKey: ["bots", server], queryFn: ops.listBots });
  const [selected, setSelected] = useState(templateId ?? ""),
    [name, setName] = useState(""),
    [workspace, setWorkspace] = useState(false);
  const [pickedVersion, setPickedVersion] = useState<number | null>(null);
  const [preflight, setPreflight] = useState<WorkflowPreflightResponse | null>(null);
  const key = useRef(createUuidV4());
  const available = (q.data ?? []).filter(
    (t) => !t.archivedAt && t.publishedVersion && t.publishedConfig,
  );
  const template = available.find((t) => t.id === selected);
  const versions = useQuery({
    queryKey: ["workflow-template-versions", server, selected],
    queryFn: () => ops.listWorkflowTemplateVersions(selected),
    enabled: !!template,
  });
  const published = versions.data?.filter((v) => v.kind === "group") ?? [];
  const version = published.find(
    (v) => v.version === (pickedVersion ?? template?.publishedVersion),
  );
  if (preflight)
    return (
      <WorkflowPreflightReview
        preview={preflight}
        onBack={() => {
          setPreflight(null);
          setWorkspace(false);
        }}
        onConfirm={async () => {
          const g = await ops.createWorkflowGroupInstance({
            requestId: key.current,
            templateId: preflight.templateId,
            templateVersion: preflight.templateVersion,
            name: preflight.name,
            workspacePath: preflight.workspacePath,
            preflightDigest: preflight.digest,
          });
          await qc.invalidateQueries({ queryKey: ["bot-conversations", server] });
          router.replace({
            pathname: "/bot-chat/[conversationId]",
            params: { conversationId: g.id },
          });
        }}
      />
    );
  if (workspace && template && version)
    return (
      <NewChatWorkspaceScreen
        title={botText("选择 Group 工作目录", "Choose Group workspace")}
        createLabel={botText("核对并继续", "Check and continue")}
        onCancel={() => setWorkspace(false)}
        onCreate={async (workspacePath) => {
          setPreflight(
            await ops.checkWorkflowPreflight({
              kind: "group",
              templateId: template.id,
              templateVersion: version.version,
              name: name.trim() || version.name,
              workspacePath,
            }),
          );
          setWorkspace(false);
        }}
      />
    );
  return (
    <BotPage
      title={
        template
          ? botText("新建 Group 实例", "New Group instance")
          : botText("选择 Group 模板", "Choose Group template")
      }
      onBack={() => {
        if (template && !templateId) {
          setSelected("");
          setPickedVersion(null);
        } else router.back();
      }}
    >
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        {!template ? (
          <>
            <Text style={{ color: theme.textSecondary }}>
              {botText(
                "选择已发布且成员可用的模板，下一步设置实例名称和工作目录。",
                "Select a published template, then configure the instance name and workspace.",
              )}
            </Text>
            {q.error ? <Text style={{ color: theme.danger }}>{botError(q.error)}</Text> : null}
            {available.map((t) => (
              <BotRow
                key={t.id}
                title={(selected === t.id ? "✓ " : "") + t.name}
                subtitle={
                  "Group · " +
                  (t.publishedConfig?.botIds.length ?? t.botIds.length) +
                  " BOT · v" +
                  t.publishedVersion
                }
                leading={
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 10,
                      backgroundColor: theme.backgroundSelected,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: theme.accent, fontWeight: "700", fontSize: 19 }}>#</Text>
                  </View>
                }
                onPress={() => {
                  setSelected(t.id);
                  setPickedVersion(null);
                }}
              />
            ))}
            {!q.isLoading && !available.length ? (
              <BotRow
                title={botText(
                  "先新建并发布 Group 模板",
                  "Create and publish Group template first",
                )}
                onPress={() => router.push("/workflow-group/template")}
              />
            ) : null}
          </>
        ) : null}
        {template ? (
          <>
            <View
              style={{
                backgroundColor: theme.backgroundElement,
                borderRadius: 14,
                padding: 14,
                gap: 5,
              }}
            >
              <Text style={{ color: theme.textSecondary, fontSize: 12 }}>
                {botText("群组模板", "Group template")}
              </Text>
              <Text style={{ fontSize: 16, fontWeight: "600" }}>
                {template.name} · v{version?.version ?? template.publishedVersion}
              </Text>
            </View>
            <Text>{botText("选择已发布版本", "Select published version")}</Text>
            {versions.error ? (
              <Text style={{ color: theme.danger }}>{botError(versions.error)}</Text>
            ) : null}
            {published.map((v) => (
              <BotRow
                key={v.version}
                title={
                  (version?.version === v.version ? "✓ " : "") + "v" + v.version + " · " + v.name
                }
                subtitle={String(v.config.botIds.length) + " BOT"}
                onPress={() => setPickedVersion(v.version)}
              />
            ))}
            <Text>{botText("实例名称", "Instance name")}</Text>
            <TextInput
              accessibilityLabel="Group 名称"
              placeholder={version?.name ?? template.name}
              value={name}
              onChangeText={setName}
              style={{
                minHeight: 44,
                padding: 10,
                borderRadius: 8,
                color: theme.text,
                backgroundColor: theme.backgroundElement,
              }}
            />
            <Text>{botText("已发布成员", "Published members")}</Text>
            {version?.config.botIds.map((id) => (
              <Text key={id}>
                {bots.data?.find((b) => b.id === id)?.name ?? id}
                {version?.config.defaultBotId === id ? " · " + botText("默认回复", "Default") : ""}
              </Text>
            ))}
            <BotPrimaryButton
              label={botText("选择项目工作目录", "Choose workspace")}
              disabled={!version}
              onPress={() => {
                if (version) {
                  setPickedVersion(version.version);
                  setWorkspace(true);
                }
              }}
            />
          </>
        ) : null}
      </ScrollView>
    </BotPage>
  );
}
