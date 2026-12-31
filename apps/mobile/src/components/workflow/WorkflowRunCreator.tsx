import {
  normalizeWorkflowMaterials,
  workflowCreatorConfigReady,
  workflowCopyConfig,
} from "./workflow-creator-config";
import {
  WorkflowPreflightReview,
  WorkflowWizardSteps,
  WorkflowWizardActions,
} from "./WorkflowPreflightReview";
import {
  workflowRoleSlots,
  WorkflowPreflightRequestSchema,
  applyWorkflowRoleBindings,
  type WorkflowPreflightResponse,
} from "codex-relay/api-schema";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDesktopPaneRouter } from "@/components/chat/desktop-pane-router";
import { ActivityIndicator, ScrollView, TextInput, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { BotPage, BotRow, botError, botText } from "@/components/bots/bot-ui";
import { NewChatWorkspaceScreen } from "@/components/chat/NewChatWorkspaceScreen";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/use-theme";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import {
  createUuidV4,
  createWorkflowRun,
  checkWorkflowPreflight,
  getCodexRelayCacheIdentity,
  listWorkflowTemplates,
  listBots,
  listWorkflowTemplateVersions,
  getWorkflowRun,
} from "@/lib/codex-relay-api";
export function WorkflowRunCreator({
  templateId,
  templateVersion,
  sourceRunId,
}: {
  templateId?: string;
  templateVersion?: number;
  sourceRunId?: string;
}) {
  const router = useDesktopPaneRouter();
  const server = getCodexRelayCacheIdentity();
  const qc = useQueryClient();
  const theme = useTheme();
  const ops = useComputerOperations({
    listWorkflowTemplates,
    listBots,
    listWorkflowTemplateVersions,
    createWorkflowRun,
    checkWorkflowPreflight,
    getWorkflowRun,
  });
  const templates = useQuery({
    queryKey: ["workflow-templates", server],
    queryFn: ops.listWorkflowTemplates,
  });
  const [selected, setSelected] = useState(templateId ?? "");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [materials, setMaterials] = useState("");
  const [classification, setClassification] = useState<"non_sensitive" | "internal">(
    "non_sensitive",
  );
  const [materialAuthorization, setMaterialAuthorization] = useState(false);
  const [pickedVersion, setPickedVersion] = useState<number | null>(templateVersion ?? null);
  const [roleBindings, setRoleBindings] = useState<Record<string, string>>({});
  const [openSlot, setOpenSlot] = useState<string | null>(null);
  const bots = useQuery({ queryKey: ["bots", server], queryFn: ops.listBots });
  const [workspace, setWorkspace] = useState(false);
  const [workspacePath, setWorkspacePath] = useState("");
  const [step, setStep] = useState<1 | 2 | 3>(templateId ? 2 : 1);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const copySource = useQuery({
    queryKey: ["workflow-copy-source", server, sourceRunId],
    queryFn: () => ops.getWorkflowRun(sourceRunId!),
    enabled: !!sourceRunId,
  });
  const loadedCopy = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (sourceRunId && copySource.data && loadedCopy.current !== sourceRunId) {
      loadedCopy.current = sourceRunId;
      const config = workflowCopyConfig(copySource.data, botText("（副本）", " (copy)"));
      setSelected(config.templateId);
      setPickedVersion(config.templateVersion);
      setName(config.name);
      setDescription(config.description);
      setWorkspacePath(config.workspacePath);
      setRoleBindings(config.roleBindings);
      setMaterials(config.materials);
      setClassification(config.classification);
      setMaterialAuthorization(false);
    }
  }, [sourceRunId, copySource.data]);
  const materialPaths = normalizeWorkflowMaterials(materials);
  const configReady = workflowCreatorConfigReady({
    workspacePath,
    name,
    description,
    materialPaths,
    classification,
    authorization: materialAuthorization,
  });

  const [preflight, setPreflight] = useState<WorkflowPreflightResponse | null>(null);
  const key = useRef(createUuidV4());
  const available = (templates.data ?? []).filter(
    (t) => !t.archivedAt && t.publishedVersion !== null,
  );
  const template = available.find((t) => t.id === selected);
  const versions = useQuery({
    queryKey: ["workflow-template-versions", server, selected],
    queryFn: () => ops.listWorkflowTemplateVersions(selected),
    enabled: !!template,
  });
  const published = versions.data?.filter((v) => v.kind === "pipeline") ?? [];
  const version = published.find(
    (v) => v.version === (pickedVersion ?? template?.publishedVersion),
  );
  let slots: ReturnType<typeof workflowRoleSlots> = [];
  let roleError = "";
  try {
    if (version) slots = applyWorkflowRoleBindings(version.stages, roleBindings).slots;
  } catch (e) {
    roleError = botError(e);
  }
  if (preflight)
    return (
      <WorkflowPreflightReview
        preview={preflight}
        stepLabel={botText("4 / 4 · 创建确认", "4 / 4 · Confirm creation")}
        onBack={() => {
          setPreflight(null);
          setStep(3);
          setCheckError("");
        }}
        onConfirm={async () => {
          const run = await ops.createWorkflowRun({
            requestId: key.current,
            templateId: preflight.templateId,
            templateVersion: preflight.templateVersion,
            name: preflight.name,
            description: preflight.description,
            materialPaths: preflight.materialPaths,
            dataClassification: preflight.dataClassification,
            materialAuthorization: preflight.materialAuthorization,
            workspacePath: preflight.workspacePath,
            preflightDigest: preflight.digest,
            roleBindings: preflight.roleBindings,
          });
          await qc.invalidateQueries({ queryKey: ["workflow-runs", server] });
          router.replace({ pathname: "/workflow-run/[id]", params: { id: run.id } });
        }}
      />
    );
  if (workspace && template && version)
    return (
      <NewChatWorkspaceScreen
        title={botText("选择实例工作目录", "Choose Workflow workspace")}
        createLabel={botText("确认工作目录", "Confirm workspace")}
        onCancel={() => setWorkspace(false)}
        onCreate={async (path) => {
          if (workspacePath !== path) setMaterialAuthorization(false);
          setWorkspacePath(path);
          setWorkspace(false);
        }}
      />
    );
  const localBots = new Set((bots.data ?? []).filter((b) => !b.archivedAt).map((b) => b.id));
  const rolesReady =
    !!version && !roleError && slots.every((slot) => localBots.has(slot.selectedBotId));
  async function checkSelection() {
    if (!version || !template || !rolesReady || !configReady || checking) return;
    setChecking(true);
    setCheckError("");
    try {
      const preview = await ops.checkWorkflowPreflight({
        kind: "pipeline",
        templateId: template.id,
        templateVersion: version.version,
        name: name.trim() || version.name,
        description: description.trim(),
        materialPaths,
        dataClassification: classification,
        materialAuthorization,
        workspacePath,
        roleBindings,
      });
      setPreflight(preview);
    } catch (e) {
      setCheckError(botError(e));
    } finally {
      setChecking(false);
    }
  }
  return (
    <BotPage
      title={botText("新建 Pipeline 实例", "New Pipeline instance")}
      onBack={() => {
        if (checking) return;
        if (step === 3) setStep(2);
        else if (step === 2) setStep(1);
        else router.back();
      }}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <WorkflowWizardSteps step={step} />
        {sourceRunId ? (
          <Text style={{ color: theme.textSecondary }}>
            {botText(
              "仅复制配置，不复制会话、成果、审批或内部资料授权；请重新核对。",
              "Configuration only. No sessions, artifacts, approvals or internal authorization are copied; review again.",
            )}
          </Text>
        ) : null}
        {sourceRunId && copySource.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
        {sourceRunId && copySource.error ? (
          <Text onPress={() => void copySource.refetch()} style={{ color: theme.danger }}>
            {botError(copySource.error)}
          </Text>
        ) : null}
        {step === 1 ? (
          <View style={{ gap: 12 }}>
            <Text style={styles.label}>
              {botText("选择已发布模板", "Select published template")}
            </Text>
            {templates.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
            {templates.error ? (
              <Text style={{ color: theme.danger }}>{botError(templates.error)}</Text>
            ) : null}
            {available.map((t) => (
              <BotRow
                key={t.id}
                title={(selected === t.id ? "✓ " : "") + t.name}
                subtitle={
                  "v" +
                  t.publishedVersion +
                  " · " +
                  t.stages.length +
                  " " +
                  botText("阶段", "stages")
                }
                onPress={() => {
                  if (t.id === selected) return;
                  setSelected(t.id);
                  setPickedVersion(null);
                  setRoleBindings({});
                  setOpenSlot(null);
                }}
              />
            ))}
            {!templates.isLoading && !available.length ? (
              <BotRow
                title={botText("先新建并发布模板", "Create and publish a template first")}
                onPress={() => router.push("/workflow-template/new")}
              />
            ) : null}
            {template ? (
              <View style={styles.content}>
                <Text style={styles.label}>
                  {botText("选择已发布版本", "Select published version")}
                </Text>
                {versions.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
                {versions.error ? (
                  <Text style={{ color: theme.danger }}>{botError(versions.error)}</Text>
                ) : null}
                {published.map((v) => (
                  <BotRow
                    key={v.version}
                    title={
                      (version?.version === v.version ? "✓ " : "") +
                      "v" +
                      v.version +
                      " · " +
                      v.name
                    }
                    subtitle={
                      v.stages.length +
                      " " +
                      botText("阶段", "stages") +
                      (v.description ? " · " + v.description : "")
                    }
                    onPress={() => {
                      if (v.version === version?.version) return;
                      setPickedVersion(v.version);
                      setRoleBindings({});
                      setOpenSlot(null);
                    }}
                  />
                ))}
              </View>
            ) : null}

            <WorkflowWizardActions
              nextLabel={botText("下一步", "Next")}
              onBack={() => router.back()}
              disabled={!version || !!(sourceRunId && loadedCopy.current !== sourceRunId)}
              onNext={() => {
                if (version) {
                  setPickedVersion(version.version);
                  setStep(2);
                }
              }}
            />
          </View>
        ) : null}
        {step === 2 ? (
          <View style={{ gap: 12 }}>
            <Text>
              {version?.name} · v{version?.version}
            </Text>
            <Text style={styles.label}>{botText("实例名称", "Instance name")}</Text>
            <TextInput
              accessibilityLabel="实例名称"
              placeholder={version?.name ?? template?.name ?? ""}
              maxLength={120}
              value={name}
              onChangeText={setName}
              style={[
                styles.input,
                { color: theme.text, backgroundColor: theme.backgroundElement },
              ]}
            />
            <BotRow
              title={botText("选择项目工作目录", "Choose workspace")}
              subtitle={workspacePath || botText("尚未选择", "Not selected")}
              onPress={() => setWorkspace(true)}
            />
            <Text style={styles.label}>{botText("实例说明", "Description")}</Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              multiline
              maxLength={2000}
              style={[
                styles.input,
                { color: theme.text, backgroundColor: theme.backgroundElement },
              ]}
            />
            <Text style={styles.label}>
              {botText(
                "原始资料路径（工作目录内，每行一项）",
                "Source files (workspace-relative, one per line)",
              )}
            </Text>
            <TextInput
              accessibilityLabel={botText("原始资料路径", "Source file paths")}
              value={materials}
              onChangeText={(v) => {
                setMaterials(v);
                setMaterialAuthorization(false);
              }}
              multiline
              placeholder="docs/PRD.md"
              style={[
                styles.input,
                { color: theme.text, backgroundColor: theme.backgroundElement },
              ]}
            />
            <Text style={styles.label}>{botText("数据分类", "Data classification")}</Text>
            <BotRow
              title={
                (classification === "non_sensitive" ? "✓ " : "") +
                botText("非敏感演示", "Non-sensitive demo")
              }
              onPress={() => {
                setClassification("non_sensitive");
                setMaterialAuthorization(false);
              }}
            />
            <BotRow
              title={
                (classification === "internal" ? "✓ " : "") +
                botText("内部资料（需授权）", "Internal materials (authorization required)")
              }
              onPress={() => {
                setClassification("internal");
                setMaterialAuthorization(false);
              }}
            />
            {classification === "internal" ? (
              <BotRow
                title={
                  (materialAuthorization ? "✓ " : "") +
                  botText(
                    "确认所列材料已获准由现有 Codex 处理",
                    "Confirm listed materials are authorized for existing Codex processing",
                  )
                }
                onPress={() => setMaterialAuthorization(!materialAuthorization)}
              />
            ) : null}

            {materialPaths.length > 30 ||
            new Set(materialPaths).size !== materialPaths.length ||
            !WorkflowPreflightRequestSchema.shape.materialPaths.safeParse(materialPaths).success ? (
              <Text style={{ color: theme.danger }}>
                {botText(
                  "资料最多30项且不得重复，必须是工作目录内相对文件路径",
                  "Up to 30 unique workspace-relative file paths",
                )}
              </Text>
            ) : null}
            <WorkflowWizardActions
              nextLabel={botText("下一步", "Next")}
              onBack={() => setStep(1)}
              disabled={!configReady || !version}
              onNext={() => {
                setStep(3);
                setCheckError("");
              }}
            />
          </View>
        ) : null}
        {step === 3 ? (
          <View style={{ gap: 12 }}>
            <Text>
              {version?.name} · v{version?.version}
            </Text>
            <Text selectable style={{ color: theme.textSecondary }}>
              {workspacePath}
            </Text>
            <Text style={{ color: theme.textSecondary }}>
              {botText(
                "按角色槽位映射一次，执行和评审分别绑定；Manual / Script 无生产 BOT。",
                "Map each role once; production and review are separate. Manual / Script have no producer BOT.",
              )}
            </Text>
            <Text style={styles.label}>{botText("实例角色绑定", "Instance role bindings")}</Text>
            {roleError ? <Text style={{ color: theme.danger }}>{roleError}</Text> : null}
            {slots.map((slot) => (
              <View key={slot.id} style={{ gap: 6 }}>
                <BotRow
                  title={slot.label + " · " + slot.kind}
                  subtitle={
                    (bots.data?.find((b) => b.id === slot.selectedBotId)?.name ??
                      slot.selectedBotId) + (slot.locked ? " · " + botText("锁定", "Locked") : "")
                  }
                  disabled={slot.locked}
                  onPress={() => setOpenSlot(openSlot === slot.id ? null : slot.id)}
                />
                {openSlot === slot.id
                  ? (bots.data ?? [])
                      .filter((b) => !b.archivedAt)
                      .map((b) => (
                        <BotRow
                          key={b.id}
                          title={(b.id === slot.selectedBotId ? "✓ " : "") + b.name}
                          onPress={() => {
                            setRoleBindings((prev) => ({ ...prev, [slot.id]: b.id }));
                            setOpenSlot(null);
                          }}
                        />
                      ))
                  : null}
              </View>
            ))}

            {bots.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
            {bots.error ? (
              <Text style={{ color: theme.danger }}>{botError(bots.error)}</Text>
            ) : null}
            {slots.some((slot) => !localBots.has(slot.selectedBotId)) ? (
              <Text style={{ color: theme.danger }}>
                {botText(
                  "存在不可用的 BOT，请重新绑定。",
                  "An assigned BOT is unavailable. Remap the role.",
                )}
              </Text>
            ) : null}
            {version?.stages.map((s, index) => (
              <Text key={index} style={{ color: theme.textSecondary }}>
                {index + 1}. {s.name} · {s.executorKind ?? "agent"}
              </Text>
            ))}
            <Text style={{ color: theme.textSecondary }}>
              {botText(
                "普通模式 · 沿用 BOT 已有权限及技能配置",
                "Ordinary · existing BOT permissions and skills",
              )}
            </Text>
            {checkError ? <Text style={{ color: theme.danger }}>{checkError}</Text> : null}
            <WorkflowWizardActions
              nextLabel={checking ? botText("正在核对…", "Checking…") : botText("下一步", "Next")}
              disabled={!rolesReady || !configReady || checking}
              backDisabled={checking}
              onBack={() => setStep(2)}
              onNext={() => void checkSelection()}
            />
          </View>
        ) : null}
      </ScrollView>
    </BotPage>
  );
}
const styles = StyleSheet.create({
  content: { padding: 20, gap: 12 },
  label: { fontSize: 14, fontWeight: "600" },
  input: {
    borderRadius: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
});
