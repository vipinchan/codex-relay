import { workflowManifestOptions, workflowTaskModeConfig } from "./workflow-task-mode";
import {
  remapWorkflowDependencies,
  toggleWorkflowInput,
  workflowOutputPathIssue,
} from "./workflow-template-dependencies";
import { WorkflowVersionReferences } from "./WorkflowVersionReferences";
import { Alert } from "@/lib/platform-alert";
import { exportTemplateJson } from "./template-file-io";
import { workflowStarterTemplate } from "./workflow-starter-templates";
import * as Clipboard from "expo-clipboard";
import { WorkflowTemplateImport } from "./WorkflowTemplateImport";
import { encodePortableTemplate } from "./workflow-portable-template";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDesktopPaneRouter } from "@/components/chat/desktop-pane-router";
import { ActivityIndicator, Pressable, ScrollView, Switch, TextInput, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  WorkflowLightTemplateCreateSchema,
  workflowInputRefsValid,
  WorkflowLightStageDefinitionSchema,
  type WorkflowLightStageDefinition,
} from "codex-relay/api-schema";
import { BotPage, BotPrimaryButton, BotRow, botError, botText } from "@/components/bots/bot-ui";
import { AppBottomSheet, SheetActionRow } from "@/components/ui/bottom-sheet";
import { Text } from "@/components/ui/text";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useTheme } from "@/hooks/use-theme";
import {
  archiveWorkflowTemplate,
  deleteWorkflowTemplateDraft,
  createUuidV4,
  createWorkflowTemplate,
  editWorkflowTemplate,
  getCodexRelayCacheIdentity,
  getWorkflowTemplate,
  listBots,
  listWorkflowTemplateVersions,
  publishWorkflowTemplate,
} from "@/lib/codex-relay-api";

const blank = (): WorkflowLightStageDefinition => ({
  name: "",
  botId: "",
  producerSlotId: createUuidV4(),
  instructions: "",
  requireApproval: true,
  autoReworkLimit: 1,
});
export function WorkflowTemplateEditor({ id, importOpen }: { id?: string; importOpen?: boolean }) {
  const router = useDesktopPaneRouter();
  const server = getCodexRelayCacheIdentity();
  const qc = useQueryClient();
  const theme = useTheme();
  const ops = useComputerOperations({
    listBots,
    listWorkflowTemplateVersions,
    getWorkflowTemplate,
    createWorkflowTemplate,
    editWorkflowTemplate,
    publishWorkflowTemplate,
    archiveWorkflowTemplate,
    deleteWorkflowTemplateDraft,
  });
  const bots = useQuery({ queryKey: ["bots", server], queryFn: ops.listBots });
  const template = useQuery({
    queryKey: ["workflow-template", server, id],
    queryFn: () => ops.getWorkflowTemplate(id!),
    enabled: !!id,
  });
  const versions = useQuery({
    queryKey: ["workflow-template-versions", server, id],
    queryFn: () => ops.listWorkflowTemplateVersions(id!),
    enabled: !!id && !!template.data?.publishedVersion,
  });
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [stages, setStages] = useState<WorkflowLightStageDefinition[]>([blank()]);
  const [revision, setRevision] = useState<number | undefined>();
  const [select, setSelect] = useState<number | null>(null);
  const [editingStage, setEditingStage] = useState<number | null>(null);
  const [section, setSection] = useState<"detail" | "edit" | "history">(id ? "detail" : "edit");
  const [reviewerSelect, setReviewerSelect] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const loaded = useRef<string | undefined>(undefined);
  const requestId = useRef(createUuidV4());
  const copyId = useRef(createUuidV4());
  useEffect(() => {
    if (template.data && loaded.current !== template.data.id) {
      loaded.current = template.data.id;
      setSection("detail");
      setEditingStage(null);
      setName(template.data.name);
      setDescription(template.data.description ?? "");
      setStages(
        template.data.stages.map((stage) => ({
          ...stage,
          ...((stage.executorKind ?? "agent") === "agent" && !stage.producerSlotId
            ? { producerSlotId: createUuidV4() }
            : {}),
          ...(stage.reviewer && !stage.reviewer.slotId
            ? { reviewer: { ...stage.reviewer, slotId: createUuidV4() } }
            : {}),
        })),
      );
      setRevision(template.data.revision);
    }
  }, [template.data]);
  const normalizedStages = stages.map((s) => {
    const { outputFiles, script, ...rest } = s;
    const paths = outputFiles?.map((x) => x.trim()).filter(Boolean);
    return {
      ...rest,
      ...(script
        ? { script: { ...script, command: script.command.filter((x) => x.length > 0) } }
        : {}),
      ...(paths?.length ? { outputFiles: paths } : {}),
    };
  });
  const localBots = new Set((bots.data ?? []).filter((b) => !b.archivedAt).map((b) => b.id));
  const missingRoles = normalizedStages.some(
    (s) => (s.botId && !localBots.has(s.botId)) || (s.reviewer && !localBots.has(s.reviewer.botId)),
  );
  const outputIssues = stages.map((stage) => workflowOutputPathIssue(stage.outputFiles));
  const valid =
    !missingRoles &&
    outputIssues.every((issue) => issue === null) &&
    workflowInputRefsValid(normalizedStages) &&
    normalizedStages.every(
      (s, i) =>
        !s.fanout ||
        workflowManifestOptions(normalizedStages, i).some(
          (option) =>
            option.sourceStageIndex === s.fanout!.sourceStageIndex &&
            option.manifestPath === s.fanout!.manifestPath,
        ),
    ) &&
    normalizedStages.every((s) =>
      (s.executorKind ?? "agent") === "agent"
        ? !!s.botId
        : s.executorKind === "script"
          ? !!s.script?.command.length
          : !s.botId,
    ) &&
    WorkflowLightTemplateCreateSchema.safeParse({
      requestId: requestId.current,
      name,
      description,
      stages: normalizedStages,
    }).success;
  const archived = !!template.data?.archivedAt;
  const dirty =
    !!template.data &&
    (template.data.name !== name ||
      (template.data.description ?? "") !== description ||
      !WorkflowLightStageDefinitionSchema.array().safeParse(normalizedStages).success ||
      JSON.stringify(template.data.stages) !==
        JSON.stringify(
          WorkflowLightStageDefinitionSchema.array().safeParse(normalizedStages).data,
        ));
  function patch(index: number, update: Partial<WorkflowLightStageDefinition>) {
    setStages((old) => old.map((s, i) => (i === index ? { ...s, ...update } : s)));
  }
  async function perform(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      await qc.invalidateQueries({ queryKey: ["workflow-templates", server] });
      await qc.invalidateQueries({ queryKey: ["workflow-template", server, id] });
      await qc.invalidateQueries({ queryKey: ["workflow-template-versions", server, id] });
    } catch (e) {
      setError(botError(e));
    } finally {
      setBusy(false);
    }
  }
  function save() {
    void perform(async () => {
      if (id) {
        const t = await ops.editWorkflowTemplate(id, {
          expectedRevision: revision!,
          name,
          description,
          stages: normalizedStages,
        });
        setRevision(t.revision);
        setSection("detail");
      } else {
        const t = await ops.createWorkflowTemplate({
          requestId: requestId.current,
          name,
          description,
          stages: normalizedStages,
        });
        router.replace({ pathname: "/workflow-template/[id]", params: { id: t.id } });
      }
    });
  }
  const move = (index: number, delta: number) =>
    setStages((old) => {
      const order = old.map((_, i) => i);
      const to = index + delta;
      if (to < 0 || to >= order.length) return old;
      [order[index], order[to]] = [order[to]!, order[index]!];
      return remapWorkflowDependencies(old, order);
    });
  return (
    <BotPage
      title={
        editingStage !== null
          ? botText("阶段配置", "Stage configuration")
          : section === "history"
            ? botText("版本历史", "Version history")
            : section === "edit"
              ? id
                ? botText("编辑模板草稿", "Edit template draft")
                : botText("新建模板", "New template")
              : botText("Pipeline 模板", "Pipeline template")
      }
      onBack={() => {
        if (editingStage !== null) setEditingStage(null);
        else if (id && section !== "detail") setSection("detail");
        else router.back();
      }}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {editingStage === null ? (
          <>
            {id && template.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
            {error || template.error ? (
              <Text style={{ color: theme.danger }}>{error || botError(template.error)}</Text>
            ) : null}
            {id && template.data && section === "detail" ? (
              <>
                <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <Text style={{ color: theme.textSecondary }}>Pipeline</Text>
                    <Text
                      style={{
                        color: archived ? theme.textSecondary : theme.accent,
                        fontWeight: "600",
                      }}
                    >
                      {archived
                        ? botText("已归档", "Archived")
                        : template.data.publishedVersion
                          ? botText("已发布", "Published")
                          : botText("草稿", "Draft")}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 22, fontWeight: "700" }}>{template.data.name}</Text>
                  {template.data.description ? (
                    <Text style={{ color: theme.textSecondary }}>{template.data.description}</Text>
                  ) : null}
                  <Text>
                    {botText("当前发布版本", "Published version")} ·{" "}
                    {template.data.publishedVersion
                      ? "v" + template.data.publishedVersion
                      : botText("尚未发布", "Unpublished")}
                  </Text>
                  <Text>
                    {botText("阶段数", "Stages")} · {template.data.stages.length}
                  </Text>
                  {!archived && template.data.publishedVersion ? (
                    <BotPrimaryButton
                      label={botText("使用模板", "Use template")}
                      disabled={busy}
                      onPress={() =>
                        router.push({ pathname: "/workflow-run/new", params: { templateId: id } })
                      }
                    />
                  ) : null}
                  {!archived ? (
                    <BotRow
                      title={
                        template.data.publishedVersion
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
                  {botText("阶段定义（已保存配置）", "Stage definitions (saved configuration)")}
                </Text>
                {template.data.stages.map((stage, index) => (
                  <View
                    key={index}
                    style={[styles.card, { backgroundColor: theme.backgroundElement }]}
                  >
                    <Text style={{ fontWeight: "600" }}>
                      {index + 1}. {stage.name}
                    </Text>
                    <Text style={{ color: theme.textSecondary, fontSize: 12 }}>
                      {[
                        bots.data?.find((b) => b.id === stage.botId)?.name,
                        stage.executorKind ?? "agent",
                        stage.interactionMode === "collaborative"
                          ? botText("协作执行", "Collaborative")
                          : undefined,
                        stage.requireApproval
                          ? botText("人工门禁", "Human gate")
                          : botText("自动门禁", "Automatic gate"),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                    {stage.outputFiles?.length ? (
                      <Text style={{ color: theme.textSecondary, fontSize: 12 }}>
                        {stage.outputFiles.join(" / ")}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </>
            ) : null}
            {!id ? (
              <View style={{ gap: 8 }}>
                <Text style={styles.label}>
                  {botText("从可编辑预置模板开始", "Start from an editable preset")}
                </Text>
                {(["ppt", "coding"] as const).map((kind) => (
                  <BotRow
                    key={kind}
                    title={kind === "ppt" ? "PPT Factory · SDD" : "AI Coding Factory · SDD"}
                    disabled={
                      !!name.trim() || stages.some((s) => s.name.trim() || s.instructions.trim())
                    }
                    onPress={() => {
                      const draft = workflowStarterTemplate(
                        kind,
                        createUuidV4,
                        botText("zh", "en") === "zh",
                      );
                      setName(draft.name);
                      setDescription("");
                      setStages(draft.stages);
                    }}
                  />
                ))}
                <Text style={{ color: theme.textSecondary }}>
                  {botText(
                    "预置仅生成草稿，需选择本机 BOT、审核并发布后才可运行。",
                    "Preset fills a draft only. Select local BOTs and review/publish before execution.",
                  )}
                </Text>
              </View>
            ) : null}
            {!id ? (
              <WorkflowTemplateImport
                kind="pipeline"
                initiallyOpen={importOpen}
                onImport={(data) => {
                  if (data.kind === "pipeline") {
                    setName(data.name);
                    setDescription(data.description ?? "");
                    setStages(data.stages);
                  }
                }}
              />
            ) : null}
            {id && template.data && section === "detail" ? (
              <BotRow
                title={botText("复制为新模板草稿", "Duplicate as new draft")}
                disabled={busy}
                onPress={() =>
                  void perform(async () => {
                    const source = template.data!;
                    const copy = await ops.createWorkflowTemplate({
                      requestId: copyId.current,
                      name: source.name.slice(0, 100) + botText("（副本）", " (copy)"),
                      description: source.description,
                      stages: source.stages,
                    });
                    copyId.current = createUuidV4();
                    router.replace({
                      pathname: "/workflow-template/[id]",
                      params: { id: copy.id },
                    });
                  })
                }
              />
            ) : null}
            {id && template.data && section === "history" ? (
              <BotRow
                title={botText("复制草稿 JSON", "Copy draft JSON")}
                subtitle={botText(
                  "仅配置；请检查指令内敏感信息",
                  "Configuration only; check instructions for sensitive information",
                )}
                onPress={() =>
                  void perform(async () => {
                    await Clipboard.setStringAsync(
                      encodePortableTemplate({
                        format: "relay-workflow-template-v1",
                        kind: "pipeline",
                        name: template.data!.name,
                        description: template.data!.description,
                        stages: template.data!.stages,
                      }),
                    );
                  })
                }
              />
            ) : null}
            {id && template.data && section === "history" ? (
              <BotRow
                title={botText("导出草稿 JSON 文件", "Export draft JSON file")}
                subtitle={botText(
                  "仅配置，先检查指令中的敏感信息",
                  "Configuration only; review instructions for sensitive information",
                )}
                onPress={() =>
                  void perform(() =>
                    exportTemplateJson(
                      encodePortableTemplate({
                        format: "relay-workflow-template-v1",
                        kind: "pipeline",
                        name: template.data!.name,
                        description: template.data!.description,
                        stages: template.data!.stages,
                      }),
                    ),
                  )
                }
              />
            ) : null}
            {section === "history"
              ? versions.data
                  ?.filter((v) => v.kind === "pipeline")
                  .map((v) => (
                    <View key={v.version} style={{ gap: 4 }}>
                      <BotRow
                        title={"v" + v.version + " · " + v.name}
                        subtitle={
                          (v.description ? v.description + " · " : "") +
                          botText("复制已发布版本 JSON", "Copy published version JSON")
                        }
                        onPress={() =>
                          void perform(async () => {
                            await Clipboard.setStringAsync(
                              encodePortableTemplate({
                                format: "relay-workflow-template-v1",
                                kind: "pipeline",
                                name: v.name,
                                description: v.description,
                                stages: v.stages,
                              }),
                            );
                          })
                        }
                      />
                      <BotRow
                        title={botText("导出此版本 JSON 文件", "Export JSON file for this version")}
                        onPress={() =>
                          void perform(() =>
                            exportTemplateJson(
                              encodePortableTemplate({
                                format: "relay-workflow-template-v1",
                                kind: "pipeline",
                                name: v.name,
                                description: v.description,
                                stages: v.stages,
                              }),
                            ),
                          )
                        }
                      />
                      {id ? (
                        <WorkflowVersionReferences templateId={id} version={v.version} />
                      ) : null}
                    </View>
                  ))
              : null}
            {section === "edit" ? (
              <>
                {missingRoles ? (
                  <Text style={{ color: theme.danger }}>
                    {botText(
                      "部分 BOT 不在本机或已归档，请重新选择对应角色。",
                      "Some BOTs are missing or archived on this host; remap the affected roles.",
                    )}
                  </Text>
                ) : null}
                <Text style={styles.label}>{botText("模板名称", "Template name")}</Text>
                <TextInput
                  accessibilityLabel="模板名称"
                  editable={!archived && !busy}
                  value={name}
                  onChangeText={setName}
                  style={[
                    styles.input,
                    { color: theme.text, backgroundColor: theme.backgroundElement },
                  ]}
                  placeholder={botText("例如：工作汇报", "For example: report")}
                />
                <Text style={styles.label}>{botText("模板说明", "Template description")}</Text>
                <TextInput
                  accessibilityLabel={botText("模板说明", "Template description")}
                  editable={!archived && !busy}
                  value={description}
                  onChangeText={setDescription}
                  multiline
                  maxLength={2000}
                  style={[
                    styles.input,
                    { color: theme.text, backgroundColor: theme.backgroundElement },
                  ]}
                  placeholder={botText("用途及适用范围", "Purpose and intended use")}
                />
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <Text style={{ fontSize: 16, fontWeight: "600" }}>
                    {botText("阶段编排", "Stage arrangement")}
                  </Text>
                  {!archived ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy || stages.length >= 30}
                      onPress={() => {
                        setStages((old) => [...old, blank()]);
                        setEditingStage(stages.length);
                      }}
                    >
                      <Text style={{ color: theme.accent, fontWeight: "600", padding: 7 }}>
                        ＋ {botText("新增阶段", "Add stage")}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                {stages.map((stage, index) => (
                  <View
                    key={index}
                    style={[styles.card, { backgroundColor: theme.backgroundElement }]}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          backgroundColor: theme.backgroundSelected,
                          justifyContent: "center",
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ color: theme.accent, fontWeight: "600" }}>{index + 1}</Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                        <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "600" }}>
                          {stage.name || botText("未命名阶段", "Untitled stage")}
                        </Text>
                        <Text
                          numberOfLines={2}
                          style={{ fontSize: 12, color: theme.textSecondary }}
                        >
                          {[
                            bots.data?.find((b) => b.id === stage.botId)?.name,
                            stage.executorKind ?? "agent",
                            stage.interactionMode === "collaborative"
                              ? botText("协作执行", "Collaborative")
                              : undefined,
                            stage.requireApproval
                              ? botText("人工门禁", "Human gate")
                              : botText("自动门禁", "Automatic gate"),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          botText("配置阶段", "Configure stage") + " " + (index + 1)
                        }
                        onPress={() => setEditingStage(index)}
                        style={{ padding: 8 }}
                      >
                        <Text style={{ color: theme.accent, fontWeight: "600" }}>
                          {botText("配置", "Configure")} ›
                        </Text>
                      </Pressable>
                    </View>
                    {!archived ? (
                      <View style={styles.inline}>
                        <Pressable
                          accessibilityRole="button"
                          disabled={busy || index === 0}
                          onPress={() => move(index, -1)}
                          style={{ padding: 8, opacity: index === 0 ? 0.4 : 1 }}
                        >
                          <Text>{botText("上移", "Move up")}</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          disabled={busy || index === stages.length - 1}
                          onPress={() => move(index, 1)}
                          style={{ padding: 8, opacity: index === stages.length - 1 ? 0.4 : 1 }}
                        >
                          <Text>{botText("下移", "Move down")}</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          disabled={busy || stages.length === 1}
                          onPress={() =>
                            setStages((old) =>
                              old.length > 1
                                ? remapWorkflowDependencies(
                                    old,
                                    old.map((_, i) => i).filter((i) => i !== index),
                                  )
                                : old,
                            )
                          }
                          style={{ padding: 8, opacity: stages.length === 1 ? 0.4 : 1 }}
                        >
                          <Text style={{ color: theme.danger }}>{botText("删除", "Remove")}</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                ))}
              </>
            ) : null}
          </>
        ) : null}
        {stages.map((stage, index) =>
          editingStage === index ? (
            <View key={index} style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
              <Text style={styles.label}>
                {botText("阶段", "Stage")} {index + 1}
              </Text>
              <TextInput
                editable={!archived && !busy}
                accessibilityLabel={"阶段名称 " + (index + 1)}
                value={stage.name}
                onChangeText={(name) => patch(index, { name })}
                style={[styles.input, { color: theme.text, backgroundColor: theme.background }]}
              />
              <Text style={styles.label}>{botText("执行类型", "Executor")}</Text>
              {(["agent", "manual", "script"] as const).map((kind) => (
                <BotRow
                  key={kind}
                  disabled={busy || archived}
                  title={
                    ((stage.executorKind ?? "agent") === kind ? "✓ " : "") +
                    (kind === "agent"
                      ? "Agent · BOT"
                      : kind === "manual"
                        ? "Manual · " + botText("人工提交", "Manual submission")
                        : "Script · Codex command/exec")
                  }
                  onPress={() => {
                    if ((stage.executorKind ?? "agent") !== kind)
                      patch(index, {
                        executorKind: kind,
                        botId: kind === "agent" ? "" : undefined,
                        script: kind === "script" ? { command: [], timeoutMs: 60000 } : undefined,
                        fanout: undefined,
                        interactionMode: undefined,
                        producerSlotId: kind === "agent" ? createUuidV4() : undefined,
                        lockProducer: undefined,
                      });
                  }}
                />
              ))}
              {(stage.executorKind ?? "agent") === "agent" ? (
                <BotRow
                  title={
                    bots.data?.find((b) => b.id === stage.botId)?.name ??
                    botText("选择 BOT", "Select BOT")
                  }
                  disabled={archived || busy}
                  onPress={() => setSelect(index)}
                />
              ) : stage.executorKind === "script" ? (
                <>
                  <Text style={styles.label}>
                    {botText("命令 argv（每行一个参数）", "Command argv (one argument per line)")}
                  </Text>
                  <TextInput
                    accessibilityLabel={"Script 命令 " + (index + 1)}
                    editable={!archived && !busy}
                    multiline
                    placeholder={"/usr/bin/printf\nexample"}
                    value={stage.script?.command.join("\n") ?? ""}
                    onChangeText={(value) =>
                      patch(index, {
                        script: {
                          command: value.split("\n"),
                          timeoutMs: stage.script?.timeoutMs ?? 60000,
                        },
                      })
                    }
                    style={[
                      styles.input,
                      styles.multiline,
                      { color: theme.text, backgroundColor: theme.background },
                    ]}
                  />
                  <Text style={styles.label}>{botText("超时（毫秒）", "Timeout (ms)")}</Text>
                  <TextInput
                    accessibilityLabel={"Script 超时 " + (index + 1)}
                    editable={!archived && !busy}
                    keyboardType="numeric"
                    value={String(stage.script?.timeoutMs ?? 60000)}
                    onChangeText={(value) =>
                      patch(index, {
                        script: { command: stage.script?.command ?? [], timeoutMs: Number(value) },
                      })
                    }
                    style={[styles.input, { color: theme.text, backgroundColor: theme.background }]}
                  />
                </>
              ) : null}
              {(stage.executorKind ?? "agent") === "agent" && !stage.fanout ? (
                <View style={{ gap: 8 }}>
                  <Text style={styles.label}>{botText("人机协作方式", "Collaboration mode")}</Text>
                  <BotRow
                    disabled={busy || archived}
                    title={
                      (stage.interactionMode !== "collaborative" ? "✓ " : "") +
                      botText("自动执行", "Automatic")
                    }
                    subtitle={botText(
                      "任务完成后自动进入门禁",
                      "Enter gates when the turn completes",
                    )}
                    onPress={() => patch(index, { interactionMode: undefined })}
                  />
                  <BotRow
                    disabled={busy || archived || !!stage.fanout}
                    title={
                      (stage.interactionMode === "collaborative" ? "✓ " : "") +
                      botText("协作执行", "Collaborative")
                    }
                    subtitle={botText(
                      "多轮对话和补充资料，明确提交后验收",
                      "Discuss across turns, submit explicitly for review",
                    )}
                    onPress={() =>
                      patch(index, { interactionMode: "collaborative", fanout: undefined })
                    }
                  />
                </View>
              ) : null}
              {(stage.executorKind ?? "agent") === "agent" && stage.botId ? (
                <View style={{ gap: 6 }}>
                  <Text style={styles.label}>{botText("实例角色槽", "Instance role slot")}</Text>
                  <View style={styles.inline}>
                    <Text>
                      {botText(
                        "锁定模板 BOT（实例不可替换）",
                        "Lock template BOT (no instance override)",
                      )}
                    </Text>
                    <Switch
                      disabled={archived || busy}
                      value={stage.lockProducer === true}
                      onValueChange={(lockProducer) => patch(index, { lockProducer })}
                    />
                  </View>
                  {stages
                    .slice(0, index)
                    .filter((p) => p.botId === stage.botId && p.producerSlotId)
                    .map((p, i) => (
                      <BotRow
                        key={i}
                        title={
                          (p.producerSlotId === stage.producerSlotId ? "✓ " : "") +
                          botText("共用前序角色槽", "Share earlier role slot") +
                          " · " +
                          p.name
                        }
                        disabled={archived || busy}
                        onPress={() =>
                          patch(index, {
                            producerSlotId: p.producerSlotId,
                            lockProducer: p.lockProducer,
                          })
                        }
                      />
                    ))}
                  {stages.some(
                    (p, i) =>
                      i !== index && p.producerSlotId && p.producerSlotId === stage.producerSlotId,
                  ) ? (
                    <BotRow
                      title={botText("改为独立角色槽", "Use independent role slot")}
                      disabled={archived || busy}
                      onPress={() => patch(index, { producerSlotId: createUuidV4() })}
                    />
                  ) : null}
                </View>
              ) : null}
              <Text style={styles.label}>{botText("任务指令", "Task instructions")}</Text>
              <TextInput
                editable={!archived && !busy}
                accessibilityLabel={"任务指令 " + (index + 1)}
                multiline
                value={stage.instructions}
                onChangeText={(instructions) => patch(index, { instructions })}
                style={[
                  styles.input,
                  styles.multiline,
                  { color: theme.text, backgroundColor: theme.background },
                ]}
              />
              {index > 0 || stage.inputRefs !== undefined ? (
                <View style={{ gap: 8 }}>
                  <Text style={styles.label}>{botText("上游成果", "Upstream inputs")}</Text>
                  <BotRow
                    title={
                      (stage.inputRefs === undefined ? "✓ " : "") +
                      botText("全部已验收成果（兼容默认）", "All accepted results (default)")
                    }
                    disabled={archived || busy}
                    onPress={() => patch(index, { inputRefs: undefined })}
                  />
                  <BotRow
                    title={
                      (stage.inputRefs !== undefined ? "✓ " : "") +
                      botText("指定成果", "Select results")
                    }
                    disabled={archived || busy}
                    onPress={() => patch(index, { inputRefs: stage.inputRefs ?? [] })}
                  />
                  {stage.inputRefs !== undefined ? (
                    <>
                      <Text style={{ color: theme.textSecondary }}>
                        {botText(
                          "未选时不传递普通上游成果；并行清单仍按配置读取。仅控制传递的成果版本，不限制 Codex 文件权限。",
                          "No selection means no ordinary upstream results. The parallel manifest is still read as configured. This selects handoff versions, not Codex file permissions.",
                        )}
                      </Text>
                      {normalizedStages
                        .slice(0, index)
                        .flatMap((prior, p) => [
                          {
                            sourceStageIndex: p,
                            label:
                              p +
                              1 +
                              ". " +
                              prior.name +
                              " · " +
                              botText("全部成果", "Entire result"),
                            path: undefined,
                          },
                          ...(!prior.fanout
                            ? (prior.outputFiles ?? []).map((path) => ({
                                sourceStageIndex: p,
                                path,
                                label: p + 1 + ". " + prior.name + " / " + path,
                              }))
                            : []),
                        ])
                        .map(({ label, ...ref }) => (
                          <BotRow
                            key={ref.sourceStageIndex + ":" + (ref.path ?? "")}
                            title={
                              (stage.inputRefs!.some(
                                (r) =>
                                  r.sourceStageIndex === ref.sourceStageIndex &&
                                  r.path === ref.path,
                              )
                                ? "✓ "
                                : "") + label
                            }
                            disabled={archived || busy}
                            onPress={() =>
                              patch(index, {
                                inputRefs: toggleWorkflowInput(stage.inputRefs!, ref),
                              })
                            }
                          />
                        ))}
                      {!workflowInputRefsValid(normalizedStages) ? (
                        <BotRow
                          title={botText(
                            "引用已失效，请清空并重新选择",
                            "Invalid input reference. Clear and reselect.",
                          )}
                          disabled={archived || busy}
                          onPress={() => patch(index, { inputRefs: [] })}
                        />
                      ) : null}
                    </>
                  ) : null}
                </View>
              ) : null}
              {(stage.executorKind ?? "agent") === "agent" && index > 0
                ? (() => {
                    const options = workflowManifestOptions(normalizedStages, index);
                    const mode = stage.fanout
                      ? stage.fanout.sessionMode === "shared"
                        ? "shared"
                        : "independent"
                      : "single";
                    return (
                      <View style={{ gap: 8 }}>
                        <Text style={styles.label}>{botText("执行模式", "Execution mode")}</Text>
                        {(
                          [
                            ["single", "单任务", "Single task"],
                            ["shared", "共用会话子任务", "Shared-session tasks"],
                            ["independent", "独立会话并行子任务", "Independent parallel tasks"],
                          ] as const
                        ).map(([value, zh, en]) => (
                          <BotRow
                            key={value}
                            title={(mode === value ? "✓ " : "") + botText(zh, en)}
                            disabled={archived || busy || (value !== "single" && !options.length)}
                            onPress={() =>
                              patch(index, {
                                fanout: workflowTaskModeConfig(value, options, stage.fanout),
                                ...(value !== "single"
                                  ? { interactionMode: undefined, requireApproval: true }
                                  : {}),
                              })
                            }
                          />
                        ))}
                        {stage.fanout ? (
                          <>
                            <Text style={styles.label}>
                              {botText("任务清单来源", "Task manifest")}
                            </Text>
                            {options.map(({ label, sourceStageIndex, manifestPath }) => (
                              <BotRow
                                key={sourceStageIndex + ":" + manifestPath}
                                disabled={archived || busy}
                                title={
                                  (stage.fanout?.sourceStageIndex === sourceStageIndex &&
                                  stage.fanout.manifestPath === manifestPath
                                    ? "✓ "
                                    : "") + label
                                }
                                onPress={() =>
                                  patch(index, {
                                    fanout: { ...stage.fanout!, sourceStageIndex, manifestPath },
                                  })
                                }
                              />
                            ))}
                            {!options.length ? (
                              <Text style={{ color: theme.danger }}>
                                {botText(
                                  "请在前序阶段声明 JSON 任务清单",
                                  "Declare a JSON task manifest in an earlier stage",
                                )}
                              </Text>
                            ) : null}
                            {mode === "independent" ? (
                              <>
                                <Text>
                                  {botText("最大并发任务数（1–4）", "Maximum parallel tasks (1–4)")}
                                </Text>
                                <TextInput
                                  keyboardType="numeric"
                                  editable={!archived && !busy}
                                  value={String(stage.fanout.concurrencyLimit)}
                                  onChangeText={(text) =>
                                    patch(index, {
                                      fanout: { ...stage.fanout!, concurrencyLimit: Number(text) },
                                    })
                                  }
                                  style={[
                                    styles.input,
                                    { color: theme.text, backgroundColor: theme.background },
                                  ]}
                                />
                              </>
                            ) : null}
                          </>
                        ) : null}
                      </View>
                    );
                  })()
                : null}
              <Text style={styles.label}>
                {botText("机器校验（可选）", "Machine validation (optional)")}
              </Text>
              {(
                [
                  [undefined, botText("不使用额外机器校验", "No optional validator")],
                  ["json-object-v1", botText("结果为 JSON 对象", "Result is a JSON object")],
                  [
                    "nonempty-files-v1",
                    botText("声明的成果文件非空", "Declared output files are nonempty"),
                  ],
                ] as const
              ).map(([validatorId, label]) => (
                <BotRow
                  key={validatorId ?? "none"}
                  title={(stage.validatorId === validatorId ? "✓ " : "") + label}
                  disabled={archived || busy}
                  onPress={() => patch(index, { validatorId })}
                />
              ))}
              <Text style={styles.label}>
                {botText("独立 Reviewer（可选）", "Independent Reviewer (optional)")}
              </Text>
              <BotRow
                disabled={archived || busy}
                title={
                  stage.reviewer
                    ? (bots.data?.find((b) => b.id === stage.reviewer?.botId)?.name ??
                      botText("Reviewer BOT", "Reviewer BOT"))
                    : botText("选择 Reviewer BOT", "Select Reviewer BOT")
                }
                onPress={() => setReviewerSelect(index)}
              />
              {stage.reviewer ? (
                <>
                  <View style={styles.inline}>
                    <Text>{botText("锁定 Reviewer BOT", "Lock reviewer BOT")}</Text>
                    <Switch
                      disabled={archived || busy}
                      value={stage.reviewer.locked === true}
                      onValueChange={(locked) =>
                        patch(index, { reviewer: { ...stage.reviewer!, locked } })
                      }
                    />
                  </View>
                  <TextInput
                    accessibilityLabel={"Reviewer 验收标准 " + (index + 1)}
                    value={stage.reviewer.criteria}
                    editable={!archived && !busy}
                    multiline
                    placeholder={botText("填写审核标准", "Enter review criteria")}
                    onChangeText={(criteria) =>
                      patch(index, { reviewer: { ...stage.reviewer!, criteria } })
                    }
                    style={[
                      styles.input,
                      styles.multiline,
                      { color: theme.text, backgroundColor: theme.background },
                    ]}
                  />
                  {!archived ? (
                    <BotRow
                      disabled={busy}
                      title={botText("移除 Reviewer", "Remove Reviewer")}
                      onPress={() => patch(index, { reviewer: undefined })}
                    />
                  ) : null}
                </>
              ) : null}
              <Text style={styles.label}>
                {botText(
                  "成果文件（相对路径，逗号分隔）",
                  "Output files (relative paths, comma-separated)",
                )}
              </Text>
              <TextInput
                editable={!archived && !busy}
                accessibilityLabel={"成果文件 " + (index + 1)}
                placeholder="report.md, summary.json"
                value={stage.outputFiles?.join(",") ?? ""}
                onChangeText={(value) => patch(index, { outputFiles: value.split(",") })}
                style={[styles.input, { color: theme.text, backgroundColor: theme.background }]}
              />
              {outputIssues[index] ? (
                <Text style={{ color: theme.danger }}>
                  {outputIssues[index] === "overlap"
                    ? botText(
                        "成果文件不得重复，也不能同时声明文件及其子路径。",
                        "Output files must not duplicate or overlap.",
                      )
                    : botText(
                        "请使用有效相对文件路径（最多 30 个，每个不超过 500 字符）。",
                        "Use valid relative file paths (up to 30, 500 characters each).",
                      )}
                </Text>
              ) : null}
              <View style={styles.inline}>
                <Text>{botText("需要人工审核", "Human approval")}</Text>
                <Switch
                  disabled={archived || busy || stage.fanout?.sessionMode === "shared"}
                  value={stage.requireApproval}
                  onValueChange={(requireApproval) => patch(index, { requireApproval })}
                />
              </View>
              <Text style={styles.label}>
                {botText("人工驳回自动返工次数", "Automatic reworks after human rejection")}
              </Text>
              <View style={styles.inline}>
                {[0, 1, 2, 3].map((limit) => (
                  <Pressable
                    key={limit}
                    disabled={archived || busy}
                    accessibilityRole="button"
                    accessibilityState={{ selected: (stage.autoReworkLimit ?? 0) === limit }}
                    onPress={() => patch(index, { autoReworkLimit: limit })}
                  >
                    <Text
                      style={{
                        color:
                          (stage.autoReworkLimit ?? 0) === limit
                            ? theme.accent
                            : theme.textSecondary,
                      }}
                    >
                      {limit === 0 ? botText("手动", "Manual") : String(limit)}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={{ color: theme.textSecondary }}>
                {botText(
                  "仅人工驳回已完成候选时生效。暂停、未知提交、聚合驳回不自动重跑。",
                  "Only applies to explicitly rejected terminal candidates. Paused, unknown and aggregate results are never replayed automatically.",
                )}
              </Text>
              <BotPrimaryButton
                label={botText("完成阶段配置", "Done")}
                onPress={() => setEditingStage(null)}
              />
            </View>
          ) : null,
        )}
        {editingStage === null && !archived && section !== "history" ? (
          <>
            {section === "edit" ? (
              <BotPrimaryButton
                label={botText("保存草稿", "Save draft")}
                onPress={save}
                disabled={!valid || busy || (!!id && !revision)}
              />
            ) : null}
            {section === "detail" && id && revision ? (
              <BotRow
                title={botText("发布已保存版本", "Publish saved draft")}
                subtitle={dirty ? botText("请先保存修改", "Save changes first") : undefined}
                onPress={() =>
                  void perform(async () => {
                    const t = await ops.publishWorkflowTemplate(id, revision);
                    setRevision(t.revision);
                  })
                }
                disabled={busy || dirty}
              />
            ) : null}
            {section === "detail" && id && revision && template.data?.publishedVersion === null ? (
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
                          void perform(async () => {
                            await ops.deleteWorkflowTemplateDraft(id, revision, "pipeline");
                            router.back();
                          }),
                      },
                    ],
                  )
                }
              />
            ) : null}
            {section === "detail" && id && revision ? (
              <BotRow
                title={botText("归档模板", "Archive template")}
                disabled={busy}
                onPress={() =>
                  void perform(async () => {
                    const t = await ops.archiveWorkflowTemplate(id, revision);
                    setRevision(t.revision);
                  })
                }
              />
            ) : null}
          </>
        ) : editingStage === null && archived ? (
          <Text>{botText("已归档，不可新建实例", "Archived. No new instances.")}</Text>
        ) : null}
      </ScrollView>
      <AppBottomSheet
        visible={select !== null || reviewerSelect !== null}
        onClose={() => {
          setSelect(null);
          setReviewerSelect(null);
        }}
        title={
          reviewerSelect !== null
            ? botText("选择 Reviewer BOT", "Select Reviewer BOT")
            : botText("选择 BOT", "Select BOT")
        }
      >
        {(bots.data ?? [])
          .filter((b) =>
            reviewerSelect !== null
              ? b.id !== stages[reviewerSelect]?.botId
              : select !== null
                ? b.id !== stages[select]?.reviewer?.botId
                : true,
          )
          .map((b) => (
            <SheetActionRow
              key={b.id}
              accessibilityLabel={b.name}
              title={b.name}
              icon="agentAsterisk"
              onPress={() => {
                if (select !== null)
                  patch(select, {
                    botId: b.id,
                    producerSlotId:
                      stages[select]?.botId === b.id
                        ? (stages[select]?.producerSlotId ?? createUuidV4())
                        : createUuidV4(),
                  });
                if (reviewerSelect !== null)
                  patch(reviewerSelect, {
                    reviewer: {
                      botId: b.id,
                      criteria: stages[reviewerSelect]?.reviewer?.criteria ?? "",
                      slotId:
                        stages[reviewerSelect]?.reviewer?.botId === b.id
                          ? (stages[reviewerSelect]?.reviewer?.slotId ?? createUuidV4())
                          : createUuidV4(),
                      locked: stages[reviewerSelect]?.reviewer?.locked,
                    },
                  });
                setSelect(null);
                setReviewerSelect(null);
              }}
            />
          ))}
      </AppBottomSheet>
    </BotPage>
  );
}
const styles = StyleSheet.create({
  content: { padding: 20, gap: 12 },
  label: { fontSize: 14, fontWeight: "600" },
  input: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    fontSize: 15,
  },
  multiline: { minHeight: 86, textAlignVertical: "top" },
  card: { padding: 12, borderRadius: 14, gap: 10 },
  inline: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
});
