import { useState, useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { router as nativeRouter, type Href } from "expo-router";
import {
  DesktopPaneRouterProvider,
  resolveDesktopPaneRoute,
  type DesktopPaneRoute,
} from "@/components/chat/desktop-pane-router";
import { WorkflowPaneStack } from "./WorkflowPaneStack";
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StyleSheet } from "react-native-unistyles";
import { useDesktopNavigation } from "@/components/chat/desktop-navigation-context";
import { DesktopWorkspaceShell } from "@/components/chat/DesktopWorkspaceShell";
import { DesktopWorkflowTable } from "./DesktopWorkflowTable";
import { WorkflowSectionHeading } from "./WorkflowSectionHeading";
import { Icon } from "@/components/ui/icon";
import { SearchableListHeader } from "@/components/ui/searchable-list-header";
import { Text } from "@/components/ui/text";
import { botError, botText } from "@/components/bots/bot-ui";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useTheme } from "@/hooks/use-theme";
import {
  getCodexRelayCacheIdentity,
  hasCodexRelaySession,
  listWorkflowRuns,
  listWorkflowTemplates,
} from "@/lib/codex-relay-api";

import { workflowStageProgressColor, workflowStateLabel } from "./workflow-presentation";
import { WorkflowGroups, WorkflowGroupTemplates } from "./WorkflowGroups";
import { WorkflowEmptyState } from "./WorkflowEmptyState";
import { WorkflowAvailabilityState } from "./WorkflowAvailabilityState";
import { useWorkflowCapability } from "@/hooks/use-workflow-capability";
import {
  workflowMatchesFilter,
  workflowBoardLane,
  workflowTemplateMatchesFilter,
  type WorkflowTemplateFilter,
  workflowPendingReviewCount,
  type WorkflowRunFilter,
} from "./workflow-run-filter";

export function WorkflowHome({
  detailContent,
  initialMode,
  initialAttention,
}: {
  detailContent?: ReactNode;
  initialMode?: "runs" | "templates";
  initialAttention?: boolean;
} = {}) {
  const theme = useTheme();
  const desktop = useDesktopNavigation();
  const sidebarCollapsed = desktop?.sidebarCollapsed ?? false;
  const [category, setCategory] = useState<"all" | "pipeline" | "group">(() => "all");
  const [pane, setPane] = useState<DesktopPaneRoute[]>(() => []);
  const [externalDismissed, setExternalDismissed] = useState(false);
  const clearPane = () => {
    setPane([]);
    setExternalDismissed(true);
  };
  const goPane = (href: Href, replace = false) => {
    const entry = desktop ? resolveDesktopPaneRoute(href) : undefined;
    if (!entry) {
      (replace ? nativeRouter.replace : nativeRouter.push)(href);
      return;
    }
    setPane((current) => [...(replace ? current.slice(0, -1) : current), entry]);
  };
  const router: typeof nativeRouter = desktop
    ? {
        ...nativeRouter,
        push: (href) => goPane(href),
        replace: (href) => goPane(href, true),
        back: () => (pane.length ? setPane((current) => current.slice(0, -1)) : clearPane()),
        canGoBack: () => pane.length > 0 || !!detailContent,
        canDismiss: () => pane.length > 1,
        dismiss: (count) => setPane((current) => current.slice(0, -Math.max(1, count ?? 1))),
      }
    : nativeRouter;
  const showPipeline = !desktop || category !== "group";
  const showGroups = !desktop || category !== "pipeline";
  const server = getCodexRelayCacheIdentity();
  const paired = hasCodexRelaySession();
  type SectionKey = "pipeline-runs" | "group-runs" | "pipeline-templates" | "group-templates";
  const [collapsedSections, setCollapsedSections] = useState<Set<SectionKey>>(() => new Set());
  const toggleSection = (key: SectionKey) => {
    setCollapsedSections((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const [mode, setMode] = useState<"runs" | "templates">(initialMode ?? "runs");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [templateFilter, setTemplateFilter] = useState<WorkflowTemplateFilter>("all");
  const [runFilter, setRunFilter] = useState<WorkflowRunFilter>(
    initialAttention ? "attention" : "all",
  );
  const [view, setView] = useState<"list" | "board">("list");
  const ops = useComputerOperations({ listWorkflowRuns, listWorkflowTemplates });
  const { version, available: workflowAvailable, incompatible } = useWorkflowCapability(paired);
  const runs = useQuery({
    queryKey: ["workflow-runs", server],
    queryFn: ops.listWorkflowRuns,
    enabled: workflowAvailable && showPipeline && mode === "runs",
    refetchInterval: 3000,
  });
  const templates = useQuery({
    queryKey: ["workflow-templates", server],
    queryFn: ops.listWorkflowTemplates,
    enabled: workflowAvailable && showPipeline && mode === "templates",
  });
  const active = mode === "runs" ? runs : templates;
  useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
      setRunFilter(initialAttention ? "attention" : "all");
    }
  }, [initialMode, initialAttention]);
  const switchMode = (next: "runs" | "templates") => {
    setMode(next);
    setSearchOpen(false);
    setQuery("");
    setRunFilter("all");
    setTemplateFilter("all");
  };
  const selectCategory = (next: typeof category) => {
    setCategory(next);
    clearPane();
    setRunFilter("all");
    setTemplateFilter("all");
  };
  const term = query.trim().toLocaleLowerCase();
  const isCollapsed = (key: SectionKey) => !term && collapsedSections.has(key);
  const pipelineKey = mode === "runs" ? "pipeline-runs" : "pipeline-templates";
  const pipelineCollapsed = isCollapsed(pipelineKey);
  const matchingRuns = (runs.data ?? []).filter((r) =>
    [r.name, r.description ?? "", r.workspacePath].some((v) =>
      v.toLocaleLowerCase().includes(term),
    ),
  );
  const matchesRunFilter = (r: (typeof matchingRuns)[number], filter: WorkflowRunFilter) =>
    workflowMatchesFilter(r.state, filter, workflowPendingReviewCount(r), !!r.archivedAt);
  const visibleRuns = matchingRuns.filter((r) => matchesRunFilter(r, runFilter));
  const visibleTemplates = (templates.data ?? []).filter(
    (t) =>
      t.name.toLocaleLowerCase().includes(term) && workflowTemplateMatchesFilter(t, templateFilter),
  );
  const renderRun = (r: NonNullable<typeof runs.data>[number]) => {
    const done = r.stages.filter((s) => s.state === "accepted").length;
    const current = r.stages.find((s) => s.state !== "accepted") ?? r.stages.at(-1);
    const state = r.archivedAt
      ? botText("已归档", "Archived")
      : workflowStateLabel(r.state, botText);
    const stateColor = r.archivedAt
      ? theme.textSecondary
      : r.state === "completed"
        ? theme.success
        : r.state === "blocked"
          ? theme.danger
          : [
                "waiting_review",
                "waiting_manual",
                "waiting_script",
                "waiting_collaboration",
              ].includes(r.state)
            ? theme.warning
            : ["cancelled", "paused", "draft"].includes(r.state)
              ? theme.textSecondary
              : theme.accent;
    const stateBg = r.archivedAt
      ? theme.backgroundSelected
      : r.state === "completed"
        ? theme.successSoft
        : r.state === "blocked"
          ? theme.dangerSoft
          : [
                "waiting_review",
                "waiting_manual",
                "waiting_script",
                "waiting_collaboration",
              ].includes(r.state)
            ? theme.warningSoft
            : ["cancelled", "paused", "draft"].includes(r.state)
              ? theme.backgroundSelected
              : theme.accentMuted;
    return (
      <Pressable
        key={r.id}
        accessibilityRole="button"
        onPress={() => router.push({ pathname: "/workflow-run/[id]", params: { id: r.id } })}
        style={[styles.runCard, { backgroundColor: theme.backgroundElement }]}
      >
        <View style={styles.cardRow}>
          <View style={[styles.cardIcon, { backgroundColor: theme.backgroundSelected }]}>
            <Icon name="workflow" size={22} tintColor={theme.accent} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text numberOfLines={1} style={{ color: theme.text, fontSize: 16, fontWeight: "600" }}>
              {r.name}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.textSecondary, fontSize: 12 }}>
              {r.templateName ?? botText("工作流模板", "Workflow template")} · v{r.templateVersion}
            </Text>
          </View>
          <Icon name="chevronRight" size={16} tintColor={theme.textSecondary} />
        </View>
        <View style={styles.cardRow}>
          <Text numberOfLines={1} style={{ flex: 1, color: theme.textSecondary, fontSize: 13 }}>
            {done === r.stages.length
              ? botText("全部阶段已通过", "All stages accepted")
              : (current?.name ?? "—")}
          </Text>
          <Text
            style={{
              color: stateColor,
              fontSize: 12,
              fontWeight: "600",
              paddingVertical: 4,
              paddingHorizontal: 8,
              borderRadius: 8,
              backgroundColor: stateBg,
            }}
          >
            {state}
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: r.stages.length > 12 ? 2 : 4 }}>
          {r.stages.map((stage, index) => (
            <View
              key={stage.id ?? index}
              style={{
                flex: 1,
                height: 5,
                borderRadius: 4,
                backgroundColor: workflowStageProgressColor(stage.state, theme),
              }}
            />
          ))}
        </View>
        <View style={styles.cardRow}>
          <Text style={{ fontSize: 12, color: theme.textSecondary }}>
            {done}/{r.stages.length} {botText("阶段通过", "stages accepted")}
          </Text>
          {workflowPendingReviewCount(r) ? (
            <Text style={{ fontSize: 12, color: theme.accent }}>
              {botText("待验收", "Review")} {workflowPendingReviewCount(r)}
            </Text>
          ) : null}
        </View>
      </Pressable>
    );
  };
  const page = (
    <SafeAreaView
      edges={desktop ? [] : ["top", "left", "right"]}
      style={[styles.page, { backgroundColor: theme.background }]}
    >
      {desktop || !workflowAvailable ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 24,
            minHeight: 64,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: theme.borderSubtle,
          }}
        >
          <Text style={{ fontSize: 18, fontWeight: "700" }}>Workflow</Text>
          {workflowAvailable ? (
            <View
              style={{
                flexDirection: "row",
                gap: 3,
                backgroundColor: theme.backgroundElement,
                borderRadius: 9,
                padding: 3,
              }}
            >
              {(["runs", "templates"] as const).map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityLabel={
                    value === "runs"
                      ? botText("查看实例", "Show instances")
                      : botText("查看模板", "Show templates")
                  }
                  accessibilityState={{ selected: mode === value }}
                  onPress={() => switchMode(value)}
                  style={{
                    paddingVertical: 7,
                    paddingHorizontal: 17,
                    borderRadius: 6,
                    backgroundColor: mode === value ? theme.background : "transparent",
                  }}
                >
                  <Text
                    style={{
                      color: mode === value ? theme.accent : theme.textSecondary,
                      fontWeight: mode === value ? "600" : "400",
                    }}
                  >
                    {value === "runs" ? botText("实例", "Instances") : botText("模板", "Templates")}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      ) : (
        <SearchableListHeader
          title="Workflow"
          searchOpen={searchOpen}
          query={query}
          searchLabel={botText("搜索工作流", "Search workflows")}
          closeLabel={botText("关闭搜索", "Close search")}
          clearLabel={botText("清除搜索", "Clear search")}
          onToggleSearch={() => {
            setSearchOpen(!searchOpen);
            if (searchOpen) setQuery("");
          }}
          onChangeQuery={setQuery}
          rightAction={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={botText("切换实例与模板", "Switch instances and templates")}
              onPress={() => {
                switchMode(mode === "runs" ? "templates" : "runs");
              }}
              style={[styles.modePill, { backgroundColor: theme.backgroundElement }]}
            >
              <Icon
                name={mode === "runs" ? "workflow" : "file"}
                size={16}
                tintColor={theme.accent}
              />
              <Text style={{ color: theme.accent, fontWeight: "600" }}>
                {mode === "runs" ? botText("实例", "Instances") : botText("模板", "Templates")}
              </Text>
            </Pressable>
          }
        />
      )}
      {!workflowAvailable ? (
        <WorkflowAvailabilityState
          state={
            !paired
              ? "unpaired"
              : incompatible
                ? "incompatible"
                : version.error
                  ? "unreachable"
                  : "loading"
          }
          onRetry={() => void version.refetch()}
          onReturn={() => (desktop ? desktop.onSelectTab("index") : nativeRouter.navigate("/"))}
        />
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {workflowAvailable && showPipeline && active.isLoading ? (
            <ActivityIndicator color={theme.accent} />
          ) : null}
          {workflowAvailable && showPipeline && active.error ? (
            <Pressable onPress={() => void active.refetch()}>
              <Text style={{ color: theme.danger }}>
                {botError(active.error)} · {botText("点击重试", "Tap to retry")}
              </Text>
            </Pressable>
          ) : null}
          {desktop ? (
            <View style={{ paddingTop: 18, gap: 6 }}>
              <Text style={{ fontSize: 25, fontWeight: "700" }}>
                {category === "group"
                  ? mode === "runs"
                    ? botText("群组协作实例", "Group instances")
                    : botText("群组协作模板", "Group templates")
                  : category === "pipeline"
                    ? mode === "runs"
                      ? botText("工作流实例", "Workflow instances")
                      : botText("工作流模板", "Workflow templates")
                    : mode === "runs"
                      ? botText("全部实例", "All instances")
                      : botText("全部模板", "All templates")}
              </Text>
              <Text style={{ color: theme.textSecondary }}>
                {mode === "runs"
                  ? botText(
                      "跟踪运行、审批与成果，必要时介入",
                      "Track execution, approvals and artifacts",
                    )
                  : botText(
                      "定义可复用的 Pipeline 与 Group",
                      "Define reusable Pipeline and Group templates",
                    )}
              </Text>
            </View>
          ) : null}
          {mode === "templates" ? (
            <View style={styles.filters}>
              {(["all", "published", "draft", "archived"] as const).map((filter) => (
                <Pressable
                  key={filter}
                  accessibilityRole="button"
                  accessibilityState={{ selected: templateFilter === filter }}
                  onPress={() => setTemplateFilter(filter)}
                  style={[
                    styles.filter,
                    {
                      backgroundColor:
                        templateFilter === filter ? theme.accentMuted : "transparent",
                      borderColor:
                        templateFilter === filter ? theme.accentBorder : theme.borderSubtle,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: templateFilter === filter ? theme.accent : theme.textSecondary,
                      fontSize: 13,
                    }}
                  >
                    {
                      {
                        all: botText("全部", "All"),
                        published: botText("已发布", "Published"),
                        draft: botText("草稿", "Draft"),
                        archived: botText("归档", "Archived"),
                      }[filter]
                    }
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {workflowAvailable && showPipeline && (
            <>
              <View style={styles.section}>
                <WorkflowSectionHeading
                  title={
                    mode === "runs"
                      ? desktop
                        ? botText("Pipeline 工作流实例", "Pipeline instances")
                        : botText("工作流实例", "Workflow instances")
                      : desktop
                        ? botText("Pipeline 模板", "Pipeline templates")
                        : botText("工作流模板", "Workflow templates")
                  }
                  count={mode === "runs" ? visibleRuns.length : visibleTemplates.length}
                  collapsed={pipelineCollapsed}
                  searchActive={!!term}
                  onToggle={() => toggleSection(pipelineKey)}
                />
                <View style={styles.sectionActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      mode === "runs"
                        ? botText("切换实例列表与看板", "Switch instance list and board")
                        : botText("导入 Pipeline 模板", "Import Pipeline template")
                    }
                    disabled={mode === "templates" && !paired}
                    onPress={() => {
                      if (mode === "runs") {
                        setView(view === "list" ? "board" : "list");
                        if (pipelineCollapsed) toggleSection(pipelineKey);
                      } else {
                        router.push({
                          pathname: "/workflow-template/new",
                          params: { mode: "import" },
                        });
                      }
                    }}
                    style={[styles.outlineAction, { borderColor: theme.borderSubtle }]}
                  >
                    <Text style={{ color: theme.text, fontSize: 13 }}>
                      {mode === "runs"
                        ? view === "list"
                          ? botText("看板", "Board")
                          : botText("列表", "List")
                        : botText("导入", "Import")}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      mode === "runs"
                        ? botText("新建 Pipeline 实例", "New Pipeline instance")
                        : botText("新建 Pipeline 模板", "New Pipeline template")
                    }
                    disabled={!paired}
                    onPress={() =>
                      router.push(mode === "runs" ? "/workflow-run/new" : "/workflow-template/new")
                    }
                    style={styles.toggle}
                  >
                    <Text
                      style={{
                        color: theme.accent,
                        fontSize: 14,
                        fontWeight: "600",
                        opacity: paired ? 1 : 0.45,
                      }}
                    >
                      ＋ {botText("新建", "New")}
                    </Text>
                  </Pressable>
                </View>
              </View>
              {mode === "runs" && !pipelineCollapsed ? (
                <View style={styles.filters}>
                  {(
                    [
                      ["all", botText("全部", "All")],
                      ["running", botText("执行中", "Running")],
                      ["review", botText("待验收", "Review")],
                      ["attention", botText("待处理", "Needs action")],
                      ["paused", botText("已暂停", "Paused")],
                      ["blocked", botText("异常", "Exception")],
                      ["completed", botText("已完成", "Completed")],
                      ["cancelled", botText("已取消", "Cancelled")],
                      ["archived", botText("归档", "Archived")],
                    ] as const
                  ).map(([filter, label]) => {
                    const count = matchingRuns.filter((r) => matchesRunFilter(r, filter)).length;
                    return (
                      <Pressable
                        key={filter}
                        accessibilityRole="button"
                        accessibilityLabel={`${label} ${count}`}
                        accessibilityState={{ selected: runFilter === filter }}
                        onPress={() => setRunFilter(filter)}
                        style={[
                          styles.filter,
                          {
                            backgroundColor:
                              runFilter === filter ? theme.accentMuted : "transparent",
                            borderColor:
                              runFilter === filter ? theme.accentBorder : theme.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: runFilter === filter ? theme.accent : theme.textSecondary,
                            fontSize: 13,
                          }}
                        >
                          {label} {count}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              {!pipelineCollapsed &&
                (mode === "runs" ? (
                  view === "list" ? (
                    desktop ? (
                      <DesktopWorkflowTable
                        columns={[
                          { title: botText("实例名称", "Instance"), weight: 2.3 },
                          { title: botText("模板", "Template"), weight: 1.4 },
                          { title: botText("当前阶段", "Current stage"), weight: 1.4 },
                          { title: botText("状态", "Status"), weight: 1.0 },
                          { title: botText("进度", "Progress"), weight: 0.8 },
                        ]}
                        rows={visibleRuns.map((r) => {
                          const done = r.stages.filter((s) => s.state === "accepted").length;
                          const current =
                            r.stages.find((s) => s.state !== "accepted") ?? r.stages.at(-1);
                          return {
                            id: r.id,
                            cells: [
                              r.name,
                              (r.templateName ?? botText("已发布模板", "Published template")) +
                                " · v" +
                                r.templateVersion,
                              current?.name ?? "—",
                              (r.archivedAt ? botText("已归档", "Archived") + " · " : "") +
                                workflowStateLabel(r.state, botText),
                              done + "/" + r.stages.length,
                            ],
                            statusColumn: 3,
                            statusTone:
                              r.state === "completed"
                                ? "success"
                                : r.state === "blocked"
                                  ? "danger"
                                  : workflowPendingReviewCount(r) > 0 ||
                                      r.state === "waiting_collaboration" ||
                                      r.state === "waiting_manual" ||
                                      r.state === "waiting_script"
                                    ? "attention"
                                    : "neutral",
                            progress: { done, total: r.stages.length },
                            onOpen: () =>
                              router.push({ pathname: "/workflow-run/[id]", params: { id: r.id } }),
                          };
                        })}
                      />
                    ) : (
                      visibleRuns.map(renderRun)
                    )
                  ) : (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator
                      contentContainerStyle={{ gap: 12, paddingVertical: 6 }}
                    >
                      {(
                        [
                          "running",
                          "review",
                          "attention",
                          "paused",
                          "blocked",
                          "completed",
                          "cancelled",
                          "draft",
                          "archived",
                        ] as const
                      ).map((lane) => {
                        const items = visibleRuns.filter(
                          (r) => workflowBoardLane(r.state, !!r.archivedAt) === lane,
                        );
                        if (lane === "archived" && runFilter !== "archived") return null;
                        if (lane === "draft" && items.length === 0) return null;
                        const titles = {
                          draft: botText("草稿", "Draft"),
                          running: botText("执行中", "Running"),
                          review: botText("待验收", "Review"),
                          paused: botText("已暂停", "Paused"),
                          attention: botText("待处理", "Needs action"),
                          blocked: botText("异常", "Exception"),
                          completed: botText("已完成", "Completed"),
                          cancelled: botText("已取消", "Cancelled"),
                          archived: botText("归档", "Archived"),
                        };
                        return (
                          <View
                            key={lane}
                            style={[styles.lane, { backgroundColor: theme.backgroundElement }]}
                          >
                            <Text style={styles.heading}>
                              {titles[lane]} · {items.length}
                            </Text>
                            {items.map(renderRun)}
                          </View>
                        );
                      })}
                    </ScrollView>
                  )
                ) : desktop ? (
                  <DesktopWorkflowTable
                    columns={[
                      { title: botText("模板名称", "Template"), weight: 2.5 },
                      { title: botText("版本", "Version"), weight: 1.0 },
                      { title: botText("阶段 / 成员", "Stages / members"), weight: 0.8 },
                      { title: botText("状态", "Status"), weight: 1.0 },
                    ]}
                    rows={(templates.data ?? [])
                      .filter(
                        (t) =>
                          t.name.toLocaleLowerCase().includes(term) &&
                          workflowTemplateMatchesFilter(t, templateFilter),
                      )
                      .map((t) => ({
                        id: t.id,
                        cells: [
                          t.name,
                          t.publishedVersion ? "v" + t.publishedVersion : "—",
                          String(t.stages.length),
                          t.archivedAt
                            ? botText("已归档", "Archived")
                            : t.publishedVersion
                              ? botText("已发布", "Published")
                              : botText("草稿", "Draft"),
                        ],
                        statusColumn: 3,
                        statusTone: t.archivedAt
                          ? "neutral"
                          : t.publishedVersion
                            ? "success"
                            : "neutral",
                        onOpen: () =>
                          router.push({
                            pathname: "/workflow-template/[id]",
                            params: { id: t.id },
                          }),
                      }))}
                  />
                ) : (
                  visibleTemplates.map((t) => (
                    <Pressable
                      key={t.id}
                      accessibilityRole="button"
                      onPress={() =>
                        router.push({ pathname: "/workflow-template/[id]", params: { id: t.id } })
                      }
                      style={[styles.runCard, { backgroundColor: theme.backgroundElement }]}
                    >
                      <View style={styles.cardRow}>
                        <View
                          style={[styles.cardIcon, { backgroundColor: theme.backgroundSelected }]}
                        >
                          <Icon name="file" size={20} tintColor={theme.accent} />
                        </View>
                        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                          <Text
                            numberOfLines={1}
                            style={{ color: theme.text, fontSize: 16, fontWeight: "600" }}
                          >
                            {t.name}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={{ color: theme.textSecondary, fontSize: 12 }}
                          >
                            {t.publishedVersion ? "v" + t.publishedVersion + " · " : ""}
                            {t.stages.length} {botText("阶段", "stages")} · Pipeline
                          </Text>
                        </View>
                        <Text
                          style={{
                            color:
                              t.publishedVersion && !t.archivedAt
                                ? theme.accent
                                : theme.textSecondary,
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
                        <Text
                          numberOfLines={2}
                          style={{ fontSize: 12, color: theme.textSecondary }}
                        >
                          {t.description}
                        </Text>
                      ) : null}
                    </Pressable>
                  ))
                ))}
              {!pipelineCollapsed &&
              paired &&
              !active.isLoading &&
              !active.error &&
              (mode === "runs"
                ? visibleRuns.length
                : (templates.data ?? []).filter(
                    (t) =>
                      t.name.toLocaleLowerCase().includes(term) &&
                      workflowTemplateMatchesFilter(t, templateFilter),
                  ).length) === 0 ? (
                <WorkflowEmptyState>
                  {mode === "runs"
                    ? botText("暂无 Pipeline 实例", "No Pipeline instances")
                    : botText("暂无 Pipeline 模板", "No Pipeline templates")}
                </WorkflowEmptyState>
              ) : null}
            </>
          )}
          {workflowAvailable &&
            showGroups &&
            (mode === "runs" ? (
              <WorkflowGroups
                paired={paired}
                term={term}
                collapsed={isCollapsed("group-runs")}
                onToggleCollapse={() => toggleSection("group-runs")}
              />
            ) : (
              <WorkflowGroupTemplates
                paired={paired}
                term={term}
                filter={templateFilter}
                collapsed={isCollapsed("group-templates")}
                onToggleCollapse={() => toggleSection("group-templates")}
              />
            ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
  if (!desktop) return page;
  return (
    <DesktopWorkspaceShell
      actions={
        workflowAvailable ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={botText("搜索工作流", "Search workflows")}
            onPress={() => {
              clearPane();
              setSearchOpen(!searchOpen);
              if (searchOpen) setQuery("");
            }}
            style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}
          >
            <Icon name="search" size={18} tintColor={theme.textSecondary} />
          </Pressable>
        ) : undefined
      }
      sidebar={() => (
        <View style={{ flex: 1, padding: sidebarCollapsed ? 5 : 10, gap: 6 }}>
          {workflowAvailable && !sidebarCollapsed && searchOpen && (
            <TextInput
              accessibilityLabel={botText("搜索工作流", "Search workflows")}
              placeholder={
                mode === "runs"
                  ? botText("搜索实例", "Search instances")
                  : botText("搜索模板", "Search templates")
              }
              placeholderTextColor={theme.textSecondary}
              value={query}
              onChangeText={setQuery}
              style={{
                minHeight: 36,
                borderRadius: 7,
                backgroundColor: theme.backgroundElement,
                paddingHorizontal: 10,
                color: theme.text,
              }}
            />
          )}
          {!sidebarCollapsed && (
            <Text style={{ color: theme.textSecondary, fontSize: 12, paddingVertical: 8 }}>
              {botText("工作流管理", "Workflow management")}
            </Text>
          )}
          {(
            [
              { key: "all", label: botText("全部", "All"), icon: "menu" },
              { key: "pipeline", label: botText("工作流", "Workflows"), icon: "workflow" },
              { key: "group", label: botText("群组协作", "Group collaboration"), icon: "users" },
            ] as const
          ).map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: category === item.key }}
              onPress={() => selectCategory(item.key)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 9,
                padding: 10,
                borderRadius: 7,
                backgroundColor: category === item.key ? theme.backgroundSelected : "transparent",
              }}
            >
              <Icon
                name={item.icon}
                size={17}
                tintColor={category === item.key ? theme.accent : theme.textSecondary}
              />
              {!sidebarCollapsed && (
                <Text
                  style={{
                    color: category === item.key ? theme.accent : theme.text,
                    fontWeight: category === item.key ? "600" : "400",
                  }}
                >
                  {item.label}
                </Text>
              )}
            </Pressable>
          ))}
        </View>
      )}
    >
      <DesktopPaneRouterProvider value={router}>
        <WorkflowPaneStack
          pane={pane}
          rootDetail={!externalDismissed ? detailContent : undefined}
          home={page}
        />
      </DesktopPaneRouterProvider>
    </DesktopWorkspaceShell>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 32, gap: 10 },
  toggle: { minHeight: 36, justifyContent: "center", paddingHorizontal: 4 },
  modePill: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: 18,
  },
  sectionActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  outlineAction: {
    minHeight: 32,
    justifyContent: "center",
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 8,
  },
  section: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
  },
  heading: { fontSize: 16, fontWeight: "600" },
  runCard: { padding: 14, borderRadius: 14, gap: 10 },
  cardRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  cardIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  lane: { width: 260, padding: 12, borderRadius: 12, gap: 8 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
  filter: {
    minHeight: 32,
    justifyContent: "center",
    paddingHorizontal: 9,
    borderRadius: 18,
    borderWidth: 1,
  },
});
