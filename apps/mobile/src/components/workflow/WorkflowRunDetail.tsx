import {
  filterWorkflowTasks,
  workflowTaskCounts,
  type WorkflowTaskFilter,
} from "./workflow-run-filter";
import { WorkflowAggregateResult } from "./WorkflowAggregateResult";
import { pickManualUpload } from "./manual-upload-picker";
import {
  WORKFLOW_MANUAL_UPLOAD_TOTAL_MAX_BYTES,
  type WorkflowManualUpload,
  type WorkflowRevisionPreview,
  type WorkflowLightRun,
} from "codex-relay/api-schema";
import { Alert } from "@/lib/platform-alert";
import { createContext, useContext, useEffect, useState, useRef, type ReactNode } from "react";
import {
  currentWorkflowStage,
  selectedWorkflowTask,
  stageArtifactCount,
} from "./workflow-run-layout";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Href } from "expo-router";
import { useDesktopPaneRouter } from "@/components/chat/desktop-pane-router";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { shouldShowDesktopNavigation } from "@/components/chat/workspace-layout";
import { StyleSheet } from "react-native-unistyles";
import { Icon } from "@/components/ui/icon";
import { formatArtifactSize, formatWorkflowEvent, artifactViewKind, workflowStageProgressColor } from "./workflow-presentation";
import {
  BotPage,
  BotPreviewTabs,
  BotPrimaryButton,
  BotRow,
  botError,
  botText,
} from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useTheme } from "@/hooks/use-theme";
import {
  controlWorkflowRun,
  previewWorkflowRevision,
  applyWorkflowRevision,
  submitWorkflowManual,
  decideWorkflowRun,
  getCodexRelayCacheIdentity,
  getWorkflowRun,
  listWorkflowAttempts,
  updateWorkflowRunMetadata,
  setWorkflowRunArchived,
  listWorkflowRunEvents,
} from "@/lib/codex-relay-api";
import { WorkflowAttemptHistory } from "./WorkflowAttemptHistory";
import { WorkflowArtifactScreen } from "./WorkflowArtifactScreen";
import { workflowStateLabel } from "./WorkflowHome";
const stageLabels: Record<string, [string, string]> = {
  pending: ["未开始", "Pending"],
  reserved: ["待派发", "Reserved"],
  sent_unknown: ["待确认提交", "Submission unconfirmed"],
  acknowledged: ["已受理", "Acknowledged"],
  cancel_requested: ["取消中", "Cancelling"],
  running: ["执行中", "Running"],
  reviewing: ["Reviewer 审核中", "Reviewer running"],
  waiting_collaboration: ["待协作", "Awaiting collaboration"],
  waiting_manual: ["待人工提交", "Waiting for manual result"],
  waiting_script: ["待批准脚本", "Script approval required"],
  waiting_review: ["待验收", "Review"],
  accepted: ["已通过", "Accepted"],
  rejected: ["待返工", "Rejected"],
  blocked: ["待核对", "Blocked"],
  failed: ["失败", "Failed"],
  cancelled: ["已取消", "Cancelled"],
};
export function WorkflowRunDetail({
  id,
  focusedStageId,
  focusedTaskId,
  focusedAttemptId,
  focusedReview,
}: {
  id: string;
  focusedStageId?: string;
  focusedTaskId?: string;
  focusedAttemptId?: string;
  focusedReview?: boolean;
}) {
  const router = useDesktopPaneRouter();
  const scroll = useRef<ScrollView>(null);
  const theme = useTheme();
  const server = getCodexRelayCacheIdentity();
  const qc = useQueryClient();
  const ops = useComputerOperations({
    getWorkflowRun,
    updateWorkflowRunMetadata,
    setWorkflowRunArchived,
    previewWorkflowRevision,
    applyWorkflowRevision,
    controlWorkflowRun,
    decideWorkflowRun,
    submitWorkflowManual,
  });
  const q = useQuery({
    queryKey: ["workflow-run", server, id],
    queryFn: () => ops.getWorkflowRun(id),
    refetchInterval: 3000,
  });
  const run = q.data;
  const { width } = useWindowDimensions();
  const desktop = shouldShowDesktopNavigation(width);

  const [selectedStageId, setSelectedStageId] = useState<string | undefined>(focusedStageId);
  const stageSelection = currentWorkflowStage(run?.stages, selectedStageId);
  const [selectedTaskId, setSelectedTaskId] = useState<string | undefined>(focusedTaskId);
  const [linkedAttemptId, setLinkedAttemptId] = useState(focusedAttemptId);
  const selectedTask = selectedWorkflowTask(stageSelection?.tasks, selectedTaskId);
  const reviewOwner = selectedTask ?? stageSelection;
  const historyOnly =
    !!linkedAttemptId &&
    (!focusedReview ||
      reviewOwner?.state !== "waiting_review" ||
      reviewOwner.attempt?.id !== linkedAttemptId ||
      !reviewOwner.attempt.resultDigest ||
      !!reviewOwner.attempt.decision ||
      !!reviewOwner.attempt.supersededAt);
  const [instanceOpen, setInstanceOpen] = useState(false);
  const [instanceTab, setInstanceTab] = useState<"settings" | "files" | "history">("settings");
  const [stagesOpen, setStagesOpen] = useState(false);
  const [filePreview, setFilePreview] = useState<RunFilePreview>();
  const [reviewOpen, setReviewOpen] = useState(!!focusedReview);
  const [inputsOpen, setInputsOpen] = useState(false);
  const selectStage = (stageId?: string) => {
    setSelectedStageId(stageId);
    setSelectedTaskId(undefined);
    setLinkedAttemptId(undefined);
    setStagesOpen(false);
    setReviewOpen(false);
    setInputsOpen(false);
    setFilePreview(undefined);
    setReason("");
    setRejectOpen(false);
    setManualText("");
    setUploadSelection(null);
    setRevisionPlan(null);
    setInstructionOpen(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  // A review deep link can refer to an old candidate. Focus review only when
  // its immutable attempt is still current; otherwise retain historical logs.
  const reviewFocusApplied = useRef(false);
  useEffect(() => {
    if (reviewFocusApplied.current || !focusedReview || !focusedAttemptId || !run) return;
    reviewFocusApplied.current = true;
    const stage = run.stages.find((s) => s.id === focusedStageId);
    const owner = focusedTaskId ? stage?.tasks?.find((t) => t.id === focusedTaskId) : stage;
    if (
      owner?.state === "waiting_review" &&
      owner.attempt?.id === focusedAttemptId &&
      owner.attempt.resultDigest &&
      !owner.attempt.decision &&
      !owner.attempt.supersededAt
    )
      setReviewOpen(true);
  }, [run, focusedReview, focusedAttemptId, focusedStageId, focusedTaskId]);
  const showStage = (tab: "artifacts" | "review" | "logs") =>
    !selectedTask &&
    (!stageSelection?.tasks?.length || !!stageSelection.attempt || tab === "logs") &&
    (tab !== "review" || reviewOpen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const manageOpen = instanceOpen && instanceTab === "settings";
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const artifactsOpen = instanceOpen && instanceTab === "files";

  const [instructionOpen, setInstructionOpen] = useState(false);
  const [taskFilters, setTaskFilters] = useState<Record<string, WorkflowTaskFilter>>({});
  const [taskReasons, setTaskReasons] = useState<Record<string, string>>({});
  const [manualText, setManualText] = useState("");
  const [revisionPlan, setRevisionPlan] = useState<WorkflowRevisionPreview | null>(null);
  const [revisionNote, setRevisionNote] = useState("");
  const [uploadSelection, setUploadSelection] = useState<{
    attemptId: string;
    files: WorkflowManualUpload[];
  } | null>(null);
  async function perform(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      await qc.invalidateQueries({ queryKey: ["workflow-run", server, id] });
      await qc.invalidateQueries({ queryKey: ["workflow-runs", server] });
      setReason("");
    } catch (e) {
      setError(botError(e));
    } finally {
      setBusy(false);
    }
  }
  function confirmCancel() {
    if (!run) return;
    Alert.alert(
      botText("取消工作流？", "Cancel workflow?"),
      botText(
        "取消后不再接力，已完成历史仍保留。",
        "No further stages will start. Completed history is retained.",
      ),
      [
        { text: botText("返回", "Back"), style: "cancel" },
        {
          text: botText("确认取消", "Confirm cancellation"),
          style: "destructive",
          onPress: () => void perform(() => ops.controlWorkflowRun(id, "cancel", run.revision)),
        },
      ],
    );
  }
  const openInstance = () => {
    if (!run) return;
    setEditName(run.name);
    setEditDescription(run.description ?? "");
    setInstanceOpen(true);
    setInstanceTab("settings");
    setFilePreview(undefined);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  function back() {
    if (instanceOpen) {
      if (busy) return;
      const close = () => {
        setInstanceOpen(false);
        setFilePreview(undefined);
      };
      if (run && (editName !== run.name || editDescription !== (run.description ?? ""))) {
        Alert.alert(
          botText("放弃修改？", "Discard changes?"),
          botText("实例设置尚未保存。", "Instance settings have not been saved."),
          [
            { text: botText("继续编辑", "Keep editing"), style: "cancel" },
            { text: botText("放弃修改", "Discard"), style: "destructive", onPress: close },
          ],
        );
      } else close();
    } else if (selectedTask || historyOnly) {
      setSelectedTaskId(undefined);
      setLinkedAttemptId(undefined);
      setFilePreview(undefined);
    } else {
      router.back();
      return;
    }
    scroll.current?.scrollTo({ y: 0, animated: false });
  }
  return (
    <RunFilePreviewContext.Provider value={desktop ? setFilePreview : undefined}>
      <BotPage
        title={
          instanceOpen
            ? botText("实例详情", "Instance details")
            : selectedTask
              ? selectedTask.key + " · " + selectedTask.name
              : (run?.name ?? "Pipeline")
        }
        onTitlePress={!instanceOpen && !selectedTask && run ? openInstance : undefined}
        onBack={back}
      >
        {instanceOpen && (
          <BotPreviewTabs
            tabs={[
              { id: "settings", label: botText("实例设置", "Settings") },
              { id: "files", label: botText("工作区文件", "Workspace files") },
              { id: "history", label: botText("运行记录", "Run history") },
            ]}
            selected={instanceTab}
            onSelect={(tab) => {
              setInstanceTab(tab);
              setFilePreview(undefined);
              scroll.current?.scrollTo({ y: 0, animated: false });
            }}
          />
        )}
        <View style={{ flex: 1, flexDirection: desktop ? "row" : "column", minHeight: 0 }}>
          {desktop && run && !instanceOpen && !selectedTask ? (
            <ScrollView
              accessibilityLabel={botText("阶段导航", "Stage navigation")}
              style={{
                width: 214,
                flexGrow: 0,
                flexShrink: 0,
                backgroundColor: theme.backgroundAlt,
                borderRightWidth: StyleSheet.hairlineWidth,
                borderRightColor: theme.borderSubtle,
              }}
              contentContainerStyle={{ padding: 12, gap: 7 }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: "600",
                  color: theme.textSecondary,
                  marginBottom: 8,
                }}
              >
                {botText("执行阶段", "Stages")} ·{" "}
                {run.stages.filter((s) => s.state === "accepted").length}/{run.stages.length}
              </Text>
              {selectedStageId && selectedStageId !== currentWorkflowStage(run.stages)?.id && (
                <BotRow
                  compact
                  title={botText("返回当前节点", "Return to current stage")}
                  onPress={() => selectStage()}
                />
              )}
              {run.stages.map((stage, index) => (
                <Pressable
                  key={stage.id}
                  accessibilityRole="button"
                  accessibilityLabel={botText("选择阶段", "Select stage") + " " + stage.name}
                  accessibilityState={{ selected: stage.id === stageSelection?.id }}
                  onPress={() => {
                    selectStage(stage.id);
                  }}
                  style={{
                    padding: 11,
                    gap: 4,
                    borderRadius: 8,
                    backgroundColor:
                      stage.id === stageSelection?.id ? theme.backgroundSelected : theme.background,
                  }}
                >
                  <Text
                    style={{
                      fontWeight: "600",
                      color: stage.id === stageSelection?.id ? theme.accent : theme.text,
                    }}
                  >
                    {index + 1}. {stage.name}
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      color:
                        stage.state === "accepted"
                          ? theme.success
                          : ["blocked", "failed", "rejected"].includes(stage.state)
                            ? theme.danger
                            : theme.textSecondary,
                    }}
                  >
                    {stageLabels[stage.state] ? botText(...stageLabels[stage.state]) : stage.state}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          <ScrollView
            style={{ flex: 1, minWidth: 0 }}
            ref={scroll}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {q.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
            {error || q.error ? (
              <Text style={{ color: theme.danger }}>{error || botError(q.error)}</Text>
            ) : null}
            {run ? (
              <>
                {!instanceOpen && !selectedTask && !desktop && (
                  <View style={{ gap: 8 }}>
                    <View style={{ flexDirection: "row", gap: 4 }}>
                      {run.stages.map((st) => (
                        <View
                          key={st.id}
                          style={{
                            flex: 1,
                            height: 5,
                            borderRadius: 3,
                            backgroundColor: workflowStageProgressColor(st.state, theme),
                          }}
                        />
                      ))}
                    </View>
                    <WorkflowDisclosure
                      title={
                        botText("阶段进度", "Stage progress") +
                        " · " +
                        run.stages.filter((st) => st.state === "accepted").length +
                        "/" +
                        run.stages.length
                      }
                      open={stagesOpen}
                      onPress={() => setStagesOpen(!stagesOpen)}
                    />
                    {!desktop && stagesOpen ? (
                      <>
                        {run.stages.map((stage, index) => (
                          <BotRow
                            key={stage.id}
                            compact
                            title={stage.name}
                            subtitle={[
                              stage.producerConfig?.name,
                              stage.executorKind === "manual"
                                ? botText("人工", "Manual")
                                : stage.executorKind === "script"
                                  ? botText("脚本", "Script")
                                  : botText("BOT 执行", "BOT execution"),
                              stage.attempt ? "v" + stage.attempt.ordinal : undefined,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            trailing={
                              <View
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 6,
                                  maxWidth: 114,
                                }}
                              >
                                <Text
                                  numberOfLines={2}
                                  style={{
                                    fontSize: 11,
                                    fontWeight: "600",
                                    color:
                                      stage.state === "accepted"
                                        ? theme.success
                                        : stage.state === "blocked" ||
                                            stage.state === "failed" ||
                                            stage.state === "rejected"
                                          ? theme.danger
                                          : stage.state === "pending" || stage.state === "cancelled"
                                            ? theme.textSecondary
                                            : theme.accent,
                                  }}
                                >
                                  {stageLabels[stage.state]
                                    ? botText(...stageLabels[stage.state])
                                    : stage.state}
                                </Text>
                                <Icon
                                  name="chevronRight"
                                  size={15}
                                  tintColor={theme.textSecondary}
                                />
                              </View>
                            }
                            leading={
                              <View
                                style={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: 10,
                                  alignItems: "center",
                                  justifyContent: "center",
                                  backgroundColor:
                                    stage.state === "accepted"
                                      ? theme.successSoft
                                      : ["failed", "blocked", "rejected"].includes(stage.state)
                                        ? theme.dangerSoft
                                        : stage.state === "pending" || stage.state === "cancelled"
                                          ? theme.backgroundSelected
                                          : theme.accentSoft,
                                }}
                              >
                                <Text
                                  style={{
                                    fontWeight: "600",
                                    color:
                                      stage.state === "accepted"
                                        ? theme.success
                                        : ["failed", "blocked", "rejected"].includes(stage.state)
                                          ? theme.danger
                                          : theme.accent,
                                  }}
                                >
                                  {stage.state === "accepted" ? "✓" : index + 1}
                                </Text>
                              </View>
                            }
                            onPress={() => {
                              selectStage(stage.id);
                            }}
                          />
                        ))}
                      </>
                    ) : null}

                    {selectedStageId &&
                      selectedStageId !== currentWorkflowStage(run.stages)?.id && (
                        <BotRow
                          compact
                          title={botText("返回当前节点", "Return to current stage")}
                          onPress={() => selectStage()}
                        />
                      )}
                  </View>
                )}
                {!instanceOpen && !selectedTask && run.state === "draft" && (
                  <BotPrimaryButton
                    label={botText("启动 Pipeline", "Start Pipeline")}
                    disabled={busy}
                    onPress={() =>
                      void perform(() => ops.controlWorkflowRun(id, "start", run.revision))
                    }
                  />
                )}
                {!instanceOpen &&
                  !selectedTask &&
                  ["paused", "pause_requested"].includes(run.state) && (
                    <BotPrimaryButton
                      label={botText("恢复工作流", "Resume workflow")}
                      disabled={busy}
                      onPress={() =>
                        void perform(() => ops.controlWorkflowRun(id, "resume", run.revision))
                      }
                    />
                  )}
                {!instanceOpen &&
                  !selectedTask &&
                  !historyOnly &&
                  stageSelection &&
                  ((stage: WorkflowLightRun["stages"][number]) => (
                    <View style={styles.stageSection}>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: theme.textSecondary }}>
                        {stage.id === currentWorkflowStage(run.stages)?.id
                          ? botText("当前阶段", "Current stage")
                          : botText("所选阶段", "Selected stage")}
                      </Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Text style={[styles.heading, { flex: 1 }]}>{stage.name}</Text>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "600",
                            color:
                              stage.state === "accepted"
                                ? theme.success
                                : ["failed", "blocked", "rejected"].includes(stage.state)
                                  ? theme.danger
                                  : stage.state === "pending" || stage.state === "cancelled"
                                    ? theme.textSecondary
                                    : theme.accent,
                          }}
                        >
                          {stageLabels[stage.state]
                            ? botText(...stageLabels[stage.state])
                            : stage.state}
                        </Text>
                      </View>
                      {stage.producerConfig?.name ? (
                        <Text style={{ fontSize: 13, color: theme.textSecondary }}>
                          {stage.producerConfig.name}
                        </Text>
                      ) : null}
                      {["failed", "blocked", "rejected"].includes(stage.state) &&
                      (stage.blockReason || stage.attempt?.reason) ? (
                        <View style={{ gap: 4 }}>
                          <Text style={{ color: theme.danger, fontSize: 13 }}>
                            {workflowFailureMessage(
                              stage.blockReason || stage.attempt?.reason || "",
                              stage.state,
                            )}
                          </Text>
                          <WorkflowTechnicalDetails>
                            <Text selectable>
                              {[stage.blockReason, stage.attempt?.reason]
                                .filter(Boolean)
                                .filter((v, i, a) => a.indexOf(v) === i)
                                .join("\n")}
                            </Text>
                          </WorkflowTechnicalDetails>
                        </View>
                      ) : null}

                      {!!stage.pendingQuestions?.length && (
                        <View style={{ gap: 6 }}>
                          <Text style={{ fontWeight: "600", color: theme.accent }}>
                            {botText("等待你确认", "Waiting for your input")}
                          </Text>
                          {stage.pendingQuestions.map((question, index) => (
                            <Text key={index}>{question}</Text>
                          ))}
                        </View>
                      )}

                      {stage.tasks?.length && !!stageArtifactCount(stage) ? (
                        <Text style={{ fontSize: 13, color: theme.textSecondary }}>
                          {stageArtifactCount(stage)} {botText("份产物", "files")}
                        </Text>
                      ) : null}
                      {stage.conversationId ? (
                        stage.state === "waiting_collaboration" &&
                        run.state === "waiting_collaboration" ? (
                          <BotPrimaryButton
                            label={botText("继续阶段对话", "Continue stage conversation")}
                            onPress={() =>
                              router.push({
                                pathname: "/bot-chat/[conversationId]",
                                params: {
                                  conversationId: stage.conversationId!,
                                  fromWorkflowRunId: id,
                                },
                              })
                            }
                          />
                        ) : (
                          <StageActionRow
                            title={
                              stage.state === "waiting_collaboration"
                                ? botText("继续阶段对话", "Continue stage conversation")
                                : botText("查看节点会话", "View stage session")
                            }
                            onPress={() =>
                              router.push({
                                pathname: "/bot-chat/[conversationId]",
                                params: {
                                  conversationId: stage.conversationId!,
                                  fromWorkflowRunId: id,
                                },
                              })
                            }
                          />
                        )
                      ) : null}
                      <>
                        {stage.state === "blocked" &&
                        !stage.tasks?.length &&
                        ["blocked", "cancel_requested"].includes(run.state) ? (
                          <>
                            {(
                              stage.attempt?.review?.phase === "blocked"
                                ? stage.attempt.review.threadId && stage.attempt.review.turnId
                                : stage.attempt?.phase === "blocked" &&
                                  stage.attempt.threadId &&
                                  stage.attempt.turnId
                            ) ? (
                              <BotPrimaryButton
                                disabled={busy}
                                label={botText(
                                  "核对原 Codex Turn",
                                  "Reconcile original Codex Turn",
                                )}
                                onPress={() =>
                                  void perform(() =>
                                    ops.controlWorkflowRun(id, "reconcile", run.revision),
                                  )
                                }
                              />
                            ) : (
                              <Text style={{ color: theme.danger }}>
                                {botText(
                                  "原执行回执缺失，禁止直接重试。",
                                  "Original execution receipt is missing; retry is disabled.",
                                )}
                              </Text>
                            )}
                          </>
                        ) : null}
                        {run.state === "blocked" &&
                        ["rejected", "failed"].includes(stage.state) &&
                        stage.attempt?.executorKind !== "aggregate" ? (
                          <BotPrimaryButton
                            label={
                              stage.state === "failed"
                                ? botText("重新执行本阶段", "Retry stage")
                                : botText("根据意见返工", "Resume revision")
                            }
                            disabled={busy}
                            onPress={() =>
                              void perform(() => ops.controlWorkflowRun(id, "retry", run.revision))
                            }
                          />
                        ) : null}
                        {!run.archivedAt &&
                        stage.state === "accepted" &&
                        [
                          "completed",
                          "waiting_review",
                          "waiting_manual",
                          "waiting_script",
                          "paused",
                          "blocked",
                        ].includes(run.state) ? (
                          <StageActionRow
                            title={botText(
                              "修订本阶段，查看影响",
                              "Revise stage and preview impact",
                            )}
                            disabled={busy}
                            onPress={() =>
                              void perform(async () => {
                                setRevisionPlan(await ops.previewWorkflowRevision(id, stage.id));
                                setRevisionNote("");
                              })
                            }
                          />
                        ) : null}
                        {revisionPlan?.stageId === stage.id ? (
                          <View style={styles.result}>
                            <Text style={styles.heading}>
                              {botText(
                                "影响范围（旧成果保留，仅失效）",
                                "Impact (prior results retained but superseded)",
                              )}
                            </Text>
                            {revisionPlan.affected.map((a) => (
                              <Text key={a.stageId}>
                                {a.name} ·{" "}
                                {stageLabels[a.state] ? botText(...stageLabels[a.state]) : a.state}
                              </Text>
                            ))}
                            <TextInput
                              accessibilityLabel="修改要求"
                              value={revisionNote}
                              onChangeText={setRevisionNote}
                              multiline
                              placeholder={botText(
                                "输入新的明确要求",
                                "Enter the revised requirements",
                              )}
                              style={[
                                styles.input,
                                { color: theme.text, backgroundColor: theme.background },
                              ]}
                            />
                            <BotPrimaryButton
                              label={botText(
                                "确认失效并重新执行",
                                "Confirm invalidation and rerun",
                              )}
                              disabled={
                                busy ||
                                !revisionNote.trim() ||
                                revisionPlan.expectedRevision !== run.revision
                              }
                              onPress={() =>
                                void perform(async () => {
                                  await ops.applyWorkflowRevision(id, {
                                    stageId: stage.id,
                                    expectedRevision: revisionPlan.expectedRevision,
                                    note: revisionNote,
                                  });
                                  setRevisionPlan(null);
                                  setRevisionNote("");
                                })
                              }
                            />
                            <BotRow
                              title={botText("取消修订", "Cancel revision")}
                              onPress={() => setRevisionPlan(null)}
                            />
                          </View>
                        ) : null}
                      </>
                    </View>
                  ))(stageSelection)}
                {instanceOpen && instanceTab === "settings" ? (
                  <>
                    <Text style={styles.heading}>
                      {workflowStateLabel(run.state)} ·{" "}
                      {run.templateName ?? botText("工作流模板", "Template")} · v
                      {run.templateVersion}
                    </Text>
                    <BotRow
                      title={botText("项目工作目录", "Workspace")}
                      subtitle={run.workspacePath}
                      onPress={() => setInstanceTab("files")}
                    />
                    {run.state === "draft" ? (
                      <>
                        <BotPrimaryButton
                          label={botText("启动 Pipeline", "Start Pipeline")}
                          disabled={busy}
                          onPress={() =>
                            void perform(() => ops.controlWorkflowRun(id, "start", run.revision))
                          }
                        />
                        <BotRow
                          title={botText("取消草稿", "Cancel draft")}
                          disabled={busy}
                          onPress={confirmCancel}
                        />
                      </>
                    ) : null}
                    {["running", "waiting_review", "waiting_collaboration"].includes(run.state) ? (
                      <BotRow
                        disabled={busy}
                        title={botText("暂停工作流", "Pause workflow")}
                        subtitle={
                          run.state === "running"
                            ? botText("当前阶段完成后暂停", "Pause after current stage")
                            : undefined
                        }
                        onPress={() =>
                          void perform(() => ops.controlWorkflowRun(id, "pause", run.revision))
                        }
                      />
                    ) : null}
                    {["paused", "pause_requested"].includes(run.state) ? (
                      <BotPrimaryButton
                        disabled={busy}
                        label={botText("恢复工作流", "Resume workflow")}
                        onPress={() =>
                          void perform(() => ops.controlWorkflowRun(id, "resume", run.revision))
                        }
                      />
                    ) : null}
                    {[
                      "running",
                      "waiting_review",
                      "paused",
                      "pause_requested",
                      "waiting_manual",
                      "waiting_script",
                      "waiting_collaboration",
                    ].includes(run.state) ||
                    (["blocked", "cancel_requested"].includes(run.state) &&
                      run.stages.some((s) => s.tasks?.length && s.state !== "accepted")) ? (
                      <BotRow
                        disabled={busy}
                        title={
                          run.state === "cancel_requested"
                            ? botText("继续取消或核对原执行", "Continue cancellation")
                            : botText("取消工作流", "Cancel workflow")
                        }
                        subtitle={botText(
                          "正在执行的 Turn 由 Codex 停止",
                          "Codex interrupts the active Turn",
                        )}
                        onPress={confirmCancel}
                      />
                    ) : null}
                    {manageOpen ? (
                      <View style={styles.result}>
                        <Text style={{ fontWeight: "600" }}>
                          {botText("实例名称", "Instance name")}
                        </Text>
                        <TextInput
                          accessibilityLabel="实例名称"
                          editable={!run.archivedAt && !busy}
                          value={editName}
                          onChangeText={setEditName}
                          style={[
                            styles.input,
                            { color: theme.text, backgroundColor: theme.backgroundElement },
                          ]}
                        />
                        <Text style={{ fontWeight: "600" }}>
                          {botText("实例说明", "Description")}
                        </Text>
                        <TextInput
                          accessibilityLabel="实例说明"
                          editable={!run.archivedAt && !busy}
                          multiline
                          maxLength={2000}
                          value={editDescription}
                          onChangeText={setEditDescription}
                          style={[
                            styles.input,
                            { color: theme.text, backgroundColor: theme.backgroundElement },
                          ]}
                        />
                        {!run.archivedAt ? (
                          <BotPrimaryButton
                            label={botText("保存名称与说明", "Save name and description")}
                            disabled={
                              busy ||
                              !editName.trim() ||
                              (editName === run.name && editDescription === (run.description ?? ""))
                            }
                            onPress={() =>
                              void perform(() =>
                                ops.updateWorkflowRunMetadata(id, {
                                  expectedRevision: run.revision,
                                  name: editName,
                                  description: editDescription,
                                }),
                              )
                            }
                          />
                        ) : null}
                        <BotRow
                          title={botText("复制配置为新实例", "Copy configuration to new instance")}
                          onPress={() =>
                            router.push({
                              pathname: "/workflow-run/new",
                              params: {
                                templateId: run.templateId,
                                templateVersion: String(run.templateVersion),
                                sourceRunId: run.id,
                              },
                            })
                          }
                        />
                        {["completed", "cancelled"].includes(run.state) ? (
                          <BotRow
                            title={
                              run.archivedAt
                                ? botText("恢复实例", "Restore instance")
                                : botText("归档实例", "Archive instance")
                            }
                            disabled={busy}
                            onPress={() =>
                              Alert.alert(
                                run.archivedAt
                                  ? botText("恢复实例", "Restore instance")
                                  : botText("归档实例", "Archive instance"),
                                run.archivedAt
                                  ? botText(
                                      "恢复到实例列表，历史成果不变。",
                                      "Return to the instance list; history and artifacts are unchanged.",
                                    )
                                  : botText(
                                      "归档仅隐藏已结束实例，保留所有成果和审批历史，可再次恢复。",
                                      "Archiving hides the terminal instance, preserves artifacts and approvals, and is reversible.",
                                    ),
                                [
                                  { text: botText("取消", "Cancel"), style: "cancel" },
                                  {
                                    text: botText("确认", "Confirm"),
                                    onPress: () =>
                                      void perform(() =>
                                        ops.setWorkflowRunArchived(id, {
                                          expectedRevision: run.revision,
                                          archive: !run.archivedAt,
                                        }),
                                      ),
                                  },
                                ],
                              )
                            }
                          />
                        ) : null}
                      </View>
                    ) : null}
                    {manageOpen && run.dataClassification ? (
                      <Text>
                        {botText("数据分类", "Data classification")}:{" "}
                        {run.dataClassification === "internal"
                          ? botText("内部资料", "Internal")
                          : botText("非敏感演示", "Non-sensitive demo")}
                      </Text>
                    ) : null}

                    {manageOpen ? (
                      <View style={styles.result}>
                        <Text style={styles.heading}>
                          {botText("冻结执行配置", "Frozen execution plan")}
                        </Text>
                        {run.stages.map((s) => (
                          <View key={s.id} style={{ gap: 3 }}>
                            <Text>
                              {s.position + 1}. {s.name} · {s.executorKind ?? "agent"}
                            </Text>
                            {(
                              [
                                ["BOT", s.producerConfig],
                                ["Reviewer", s.reviewerConfig],
                              ] as const
                            ).map(([label, b]) =>
                              b ? (
                                <Text key={label} style={{ color: theme.textSecondary }}>
                                  {label}: {b.name} ·{" "}
                                  {b.model ?? botText("Codex 默认", "Codex default")} ·{" "}
                                  {b.reasoningEffort ?? botText("默认推理", "Default effort")} ·{" "}
                                  {b.runtimeMode}
                                </Text>
                              ) : null,
                            )}
                            {s.script ? (
                              <Text selectable>
                                {botText("已登记脚本", "Registered script")}:{" "}
                                {JSON.stringify(s.script.command)} · {s.script.timeoutMs} ms
                              </Text>
                            ) : null}
                            {s.fanout?.sessionMode !== "shared" && s.fanout ? (
                              <Text>
                                {botText("并行上限", "Parallel limit")}: {s.fanout.concurrencyLimit}
                              </Text>
                            ) : null}
                            <Text>
                              {botText("门禁", "Gate")}: {s.validatorId ?? "—"}{" "}
                              {s.requireApproval
                                ? botText("人工审批", "Human approval")
                                : botText("自动", "Automatic")}
                              {" · "}
                              {botText("自动返工上限", "Auto rework limit")}{" "}
                              {s.autoReworkLimit ?? 0}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                    {manageOpen && run.preflightDigest ? (
                      <Text selectable style={{ color: theme.textSecondary }}>
                        Preflight SHA256 {run.preflightDigest}
                      </Text>
                    ) : null}
                  </>
                ) : null}
                {instanceOpen && instanceTab === "files" ? (
                  <>
                    {!!run.materialRefs?.length && (
                      <>
                        <Text style={styles.heading}>
                          {botText("输入材料", "Input materials")} · {run.materialRefs.length}
                        </Text>
                        <WorkflowInputMaterialRows run={run} />
                      </>
                    )}
                    <Text style={styles.heading}>{botText("节点产物", "Stage deliverables")}</Text>
                    {artifactsOpen
                      ? run.stages
                          .filter(
                            (s) =>
                              !!s.attempt?.artifacts?.length ||
                              !!(s.attempt?.threadId && s.conversationId) ||
                              s.tasks?.some(
                                (t) =>
                                  !!t.attempt?.artifacts?.length ||
                                  !!(t.attempt?.threadId && t.conversationId),
                              ),
                          )
                          .map((s) => (
                            <View key={s.id} style={styles.result}>
                              <Text
                                style={{
                                  fontSize: 13,
                                  fontWeight: "600",
                                  color: theme.textSecondary,
                                }}
                              >
                                {s.name} ·{" "}
                                {stageLabels[s.state] ? botText(...stageLabels[s.state]) : s.state}
                              </Text>
                              {s.attempt?.threadId && s.conversationId ? (
                                <BotRow
                                  compact
                                  title={botText("查看节点工作目录", "Browse stage workspace")}
                                  onPress={() =>
                                    router.push({
                                      pathname: "/bot-chat/[conversationId]",
                                      params: {
                                        conversationId: s.conversationId!,
                                        fromWorkflowRunId: id,
                                        openPreview: "1",
                                      },
                                    })
                                  }
                                />
                              ) : null}
                              {s.attempt?.artifacts?.map((artifact, index) => (
                                <ArtifactPreview
                                  key={artifact.path}
                                  attemptId={s.attempt!.id}
                                  attempt={s.attempt!}
                                  stage={s.name}
                                  index={index}
                                  path={artifact.path}
                                  size={artifact.size}
                                />
                              ))}
                              {s.tasks?.map((task) => (
                                <View key={task.id}>
                                  {task.attempt?.threadId && task.conversationId ? (
                                    <BotRow
                                      compact
                                      title={
                                        botText("查看任务工作目录", "Browse task workspace") +
                                        " · " +
                                        task.name
                                      }
                                      onPress={() =>
                                        router.push({
                                          pathname: "/bot-chat/[conversationId]",
                                          params: {
                                            conversationId: task.conversationId!,
                                            fromWorkflowRunId: id,
                                            openPreview: "1",
                                          },
                                        })
                                      }
                                    />
                                  ) : null}
                                  {task.attempt?.artifacts?.map((artifact, index) => (
                                    <ArtifactPreview
                                      key={task.id + artifact.path}
                                      label={task.key + " · " + artifact.path}
                                      attemptId={task.attempt!.id}
                                      attempt={task.attempt!}
                                      stage={s.name}
                                      index={index}
                                      path={artifact.path}
                                      size={artifact.size}
                                    />
                                  ))}
                                </View>
                              ))}
                            </View>
                          ))
                      : null}
                    {artifactsOpen &&
                    !run.stages.some(
                      (s) =>
                        !!s.attempt?.artifacts?.length ||
                        !!(s.attempt?.threadId && s.conversationId) ||
                        s.tasks?.some(
                          (t) =>
                            !!t.attempt?.artifacts?.length ||
                            !!(t.attempt?.threadId && t.conversationId),
                        ),
                    ) ? (
                      <Text
                        style={{ fontSize: 13, color: theme.textSecondary, paddingVertical: 6 }}
                      >
                        {botText(
                          "暂无节点产物或工作目录",
                          "No stage deliverables or workspaces yet",
                        )}
                      </Text>
                    ) : null}
                  </>
                ) : null}
                {instanceOpen && instanceTab === "history" ? (
                  <RunEventHistory
                    id={id}
                    revision={run.revision}
                    stageNames={Object.fromEntries(run.stages.map((s) => [s.id, s.name]))}
                    initiallyOpen
                  />
                ) : null}
                {!instanceOpen && historyOnly && stageSelection ? (
                  <StageHistory
                    runId={id}
                    stageId={stageSelection.id}
                    revision={run.revision}
                    taskKey={selectedTask?.key}
                    currentAttemptId={reviewOwner?.attempt?.id}
                    focusedAttemptId={linkedAttemptId}
                  />
                ) : null}
                {run.stages.map((stage) =>
                  !instanceOpen && !historyOnly && stage.id === stageSelection?.id ? (
                    <View key={stage.id} style={selectedTask ? styles.card : styles.stageSection}>
                      {!selectedTask && (
                        <>
                          <WorkflowDisclosure
                            title={botText("任务说明", "Stage instructions")}
                            open={instructionOpen}
                            onPress={() => setInstructionOpen(!instructionOpen)}
                          />
                          {instructionOpen && (
                            <View style={{ gap: 8 }}>
                              <Text selectable style={{ color: theme.textSecondary }}>
                                {stage.instructions}
                              </Text>
                              {!!stage.outputFiles?.length && (
                                <View style={{ gap: 4 }}>
                                  <Text style={{ fontWeight: "600" }}>
                                    {botText("要求交付的文件", "Required output files")}
                                  </Text>
                                  {stage.outputFiles.map((path) => (
                                    <Text
                                      key={path}
                                      selectable
                                      style={{ color: theme.textSecondary, fontSize: 13 }}
                                    >
                                      {path}
                                    </Text>
                                  ))}
                                </View>
                              )}
                            </View>
                          )}
                        </>
                      )}
                      {stage.tasks?.length ? (
                        <View style={{ gap: 10 }}>
                          {!selectedTask && (
                            <>
                              <Text style={styles.heading}>
                                {stage.fanout?.sessionMode === "shared"
                                  ? botText("共用会话子任务", "Shared-session tasks")
                                  : botText("并行子任务", "Parallel tasks")}{" "}
                                · {stage.tasks.filter((t) => t.state === "accepted").length}/
                                {stage.tasks.length}
                              </Text>
                              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                                {(
                                  [
                                    ["all", "全部", "All"],
                                    ["active", "执行/待派发", "Active"],
                                    ["review", "待审核/提交", "Review"],
                                    ["problem", "待处理", "Issues"],
                                    ["accepted", "已通过", "Accepted"],
                                    ["cancelled", "已取消", "Cancelled"],
                                  ] as const
                                )
                                  .filter(
                                    ([filter]) =>
                                      filter === "all" ||
                                      workflowTaskCounts(stage.tasks!)[filter] > 0 ||
                                      (taskFilters[stage.id] ?? "all") === filter,
                                  )
                                  .map(([filter, zh, en]) => (
                                    <Pressable
                                      key={filter}
                                      accessibilityRole="button"
                                      accessibilityState={{
                                        selected: (taskFilters[stage.id] ?? "all") === filter,
                                      }}
                                      onPress={() =>
                                        setTaskFilters((old) => ({ ...old, [stage.id]: filter }))
                                      }
                                    >
                                      <Text
                                        style={{
                                          color:
                                            (taskFilters[stage.id] ?? "all") === filter
                                              ? theme.accent
                                              : theme.textSecondary,
                                        }}
                                      >
                                        {botText(zh, en)} {workflowTaskCounts(stage.tasks!)[filter]}
                                      </Text>
                                    </Pressable>
                                  ))}
                              </View>
                              {!filterWorkflowTasks(stage.tasks, taskFilters[stage.id] ?? "all")
                                .length ? (
                                <Text style={{ color: theme.textSecondary }}>
                                  {botText("当前筛选无任务", "No tasks in this filter")}
                                </Text>
                              ) : null}
                            </>
                          )}
                          {(selectedTask
                            ? [selectedTask]
                            : filterWorkflowTasks(stage.tasks, taskFilters[stage.id] ?? "all")
                          ).map((task) =>
                            !selectedTask ? (
                              <BotRow
                                key={task.id}
                                compact
                                title={task.key + " · " + task.name}
                                subtitle={
                                  (task.attempt?.artifacts?.length ?? 0) +
                                  " " +
                                  botText("份产物", "files")
                                }
                                trailing={
                                  <View
                                    style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                                  >
                                    <Text
                                      style={{
                                        fontSize: 12,
                                        color:
                                          task.state === "accepted"
                                            ? theme.success
                                            : theme.textSecondary,
                                      }}
                                    >
                                      {stageLabels[task.state]
                                        ? botText(...stageLabels[task.state])
                                        : task.state}
                                    </Text>
                                    <Icon
                                      name="chevronRight"
                                      size={16}
                                      tintColor={theme.textSecondary}
                                    />
                                  </View>
                                }
                                onPress={() => {
                                  setSelectedStageId(stage.id);
                                  setSelectedTaskId(task.id);
                                  setLinkedAttemptId(undefined);
                                  setFilePreview(undefined);
                                  scroll.current?.scrollTo({ y: 0, animated: false });
                                }}
                              />
                            ) : (
                              <View key={task.id} style={styles.result}>
                                <Text style={styles.heading}>
                                  {stageLabels[task.state]
                                    ? botText(...stageLabels[task.state])
                                    : task.state}
                                </Text>
                                {task.conversationId ? (
                                  <BotRow
                                    title={
                                      stage.fanout?.sessionMode === "shared"
                                        ? botText("进入阶段会话", "Open stage session")
                                        : botText("查看任务会话", "View task session")
                                    }
                                    onPress={() =>
                                      router.push({
                                        pathname: "/bot-chat/[conversationId]",
                                        params: {
                                          conversationId: task.conversationId!,
                                          fromWorkflowRunId: id,
                                        },
                                      })
                                    }
                                  />
                                ) : null}
                                {task.attempt?.resultText &&
                                !task.conversationId &&
                                !task.attempt.artifacts?.length ? (
                                  <Text selectable>{task.attempt.resultText}</Text>
                                ) : null}
                                {task.attempt?.artifacts?.map((artifact, index) => (
                                  <ArtifactPreview
                                    key={artifact.path}
                                    attemptId={task.attempt!.id}
                                    attempt={task.attempt!}
                                    stage={stage.name}
                                    index={index}
                                    path={artifact.path}
                                    size={artifact.size}
                                  />
                                ))}
                                {task.attempt?.machineEvidence ? (
                                  <Text>
                                    {botText("机器校验", "Machine validation")} ·{" "}
                                    {task.attempt.machineEvidence.decision} ·{" "}
                                    {task.attempt.machineEvidence.reason}
                                  </Text>
                                ) : null}
                                {task.attempt?.review ? (
                                  <>
                                    <Text>
                                      Reviewer ·{" "}
                                      {task.attempt.review.decision ?? task.attempt.review.phase} ·{" "}
                                      {task.attempt.review.reason ?? ""}
                                    </Text>
                                    {task.attempt.review.threadId ? (
                                      <BotRow
                                        title={botText(
                                          "查看 Reviewer 会话",
                                          "View Reviewer session",
                                        )}
                                        onPress={() =>
                                          router.push({
                                            pathname: "/bot-chat/[conversationId]",
                                            params: {
                                              conversationId: task.attempt!.review!.conversationId,
                                              fromWorkflowRunId: id,
                                            },
                                          })
                                        }
                                      />
                                    ) : null}
                                  </>
                                ) : null}
                                <StageHistory
                                  runId={id}
                                  stageId={stage.id}
                                  revision={run.revision}
                                  taskKey={task.key}
                                  currentAttemptId={task.attempt?.id}
                                  focusedAttemptId={
                                    focusedTaskId === task.id ? focusedAttemptId : undefined
                                  }
                                />
                                {task.attempt?.reason ? (
                                  <Text style={{ color: theme.textSecondary }}>
                                    {task.attempt.reason}
                                  </Text>
                                ) : null}
                                {task.state === "waiting_review" &&
                                task.attempt?.resultDigest &&
                                [
                                  "running",
                                  "waiting_review",
                                  "blocked",
                                  "paused",
                                  "pause_requested",
                                ].includes(run.state) ? (
                                  <>
                                    <TextInput
                                      accessibilityLabel={task.key + " 审核意见"}
                                      placeholder={botText("驳回意见", "Rejection reason")}
                                      value={taskReasons[task.id] ?? ""}
                                      onChangeText={(value) =>
                                        setTaskReasons((prev) => ({ ...prev, [task.id]: value }))
                                      }
                                      style={[
                                        styles.input,
                                        { color: theme.text, backgroundColor: theme.background },
                                      ]}
                                    />
                                    <BotPrimaryButton
                                      label={botText("通过本任务", "Approve task")}
                                      disabled={busy}
                                      onPress={() =>
                                        void perform(async () => {
                                          await ops.decideWorkflowRun(id, {
                                            expectedRevision: run.revision,
                                            attemptId: task.attempt!.id,
                                            resultDigest: task.attempt!.resultDigest!,
                                            decision: "approve",
                                          });
                                          setSelectedTaskId(undefined);
                                          setLinkedAttemptId(undefined);
                                          setSelectedStageId(undefined);
                                          setFilePreview(undefined);
                                          setTaskReasons((prev) => ({ ...prev, [task.id]: "" }));
                                        })
                                      }
                                    />
                                    {stage.fanout?.sessionMode === "shared" &&
                                    run.state === "waiting_review" &&
                                    task.conversationId ? (
                                      <BotRow
                                        title={botText("返回协作", "Return to collaboration")}
                                        disabled={busy}
                                        onPress={() =>
                                          void perform(async () => {
                                            await ops.controlWorkflowRun(
                                              id,
                                              "return-collaboration",
                                              run.revision,
                                              task.id,
                                            );
                                            router.push({
                                              pathname: "/bot-chat/[conversationId]",
                                              params: {
                                                conversationId: task.conversationId!,
                                                fromWorkflowRunId: id,
                                              },
                                            });
                                          })
                                        }
                                      />
                                    ) : null}
                                    <BotRow
                                      title={botText("驳回本任务", "Reject task")}
                                      disabled={busy || !(taskReasons[task.id] ?? "").trim()}
                                      onPress={() =>
                                        void perform(() =>
                                          ops.decideWorkflowRun(id, {
                                            expectedRevision: run.revision,
                                            attemptId: task.attempt!.id,
                                            resultDigest: task.attempt!.resultDigest!,
                                            decision: "reject",
                                            reason: taskReasons[task.id],
                                          }),
                                        )
                                      }
                                    />
                                  </>
                                ) : null}
                                {task.state === "accepted" &&
                                stage.attempt?.executorKind === "aggregate" &&
                                stage.attempt.decision === "reject" &&
                                run.state === "blocked" ? (
                                  <BotRow
                                    title={botText(
                                      "仅返工此已验收任务",
                                      "Rework this accepted task only",
                                    )}
                                    disabled={busy}
                                    onPress={() =>
                                      void perform(() =>
                                        ops.controlWorkflowRun(
                                          id,
                                          "rework-task",
                                          run.revision,
                                          task.id,
                                        ),
                                      )
                                    }
                                  />
                                ) : null}
                                {["failed", "rejected"].includes(task.state) &&
                                run.state === "blocked" ? (
                                  <BotRow
                                    title={botText("仅重试本任务", "Retry only this task")}
                                    disabled={busy}
                                    onPress={() =>
                                      void perform(() =>
                                        ops.controlWorkflowRun(
                                          id,
                                          "retry-task",
                                          run.revision,
                                          task.id,
                                        ),
                                      )
                                    }
                                  />
                                ) : null}
                                {task.state === "blocked" &&
                                ((task.attempt?.threadId && task.attempt.turnId) ||
                                  (task.attempt?.review?.threadId &&
                                    task.attempt.review.turnId)) ? (
                                  <BotRow
                                    title={botText("核对原任务执行", "Reconcile original task")}
                                    disabled={busy}
                                    onPress={() =>
                                      void perform(() =>
                                        ops.controlWorkflowRun(
                                          id,
                                          "reconcile",
                                          run.revision,
                                          task.id,
                                        ),
                                      )
                                    }
                                  />
                                ) : null}
                              </View>
                            ),
                          )}
                        </View>
                      ) : null}

                      {!selectedTask && stage.revisionNote ? (
                        <Text>
                          {botText("经确认的修改要求", "Approved revision note")}:{" "}
                          {stage.revisionNote}
                        </Text>
                      ) : null}
                      {showStage("artifacts") ? (
                        <>
                          {stage.state === "waiting_manual" && stage.attempt ? (
                            <>
                              <Text>
                                {botText(
                                  "填写成果说明；可直接选择手机文件（单文件4 MiB、合计8 MiB），或使用项目目录已存在的声明文件。",
                                  "Submit a result note; select local files (4 MiB each, 8 MiB total), or use declared files already in the workspace.",
                                )}
                              </Text>
                              <TextInput
                                accessibilityLabel="人工成果"
                                value={manualText}
                                onChangeText={setManualText}
                                multiline
                                style={[
                                  styles.input,
                                  { color: theme.text, backgroundColor: theme.background },
                                ]}
                              />
                              {(stage.outputFiles ?? []).map((path) => {
                                const chosen =
                                  uploadSelection?.attemptId === stage.attempt!.id
                                    ? uploadSelection.files.find((f) => f.path === path)
                                    : undefined;
                                return (
                                  <View key={path}>
                                    <BotRow
                                      title={(chosen ? "✓ " : "") + path}
                                      subtitle={botText("选择本机文件", "Choose local file")}
                                      disabled={busy}
                                      onPress={() =>
                                        void perform(async () => {
                                          const upload = await pickManualUpload(path);
                                          if (!upload) return;
                                          const old =
                                            uploadSelection?.attemptId === stage.attempt!.id
                                              ? uploadSelection.files
                                              : [];
                                          const files = [
                                            ...old.filter((f) => f.path !== path),
                                            upload,
                                          ];
                                          if (
                                            files.reduce(
                                              (n, f) =>
                                                n +
                                                (f.base64.length * 3) / 4 -
                                                (f.base64.endsWith("==")
                                                  ? 2
                                                  : f.base64.endsWith("=")
                                                    ? 1
                                                    : 0),
                                              0,
                                            ) > WORKFLOW_MANUAL_UPLOAD_TOTAL_MAX_BYTES
                                          )
                                            throw Error("Total upload exceeds 8 MiB.");
                                          setUploadSelection({
                                            attemptId: stage.attempt!.id,
                                            files,
                                          });
                                        })
                                      }
                                    />
                                  </View>
                                );
                              })}
                              {uploadSelection?.attemptId === stage.attempt.id &&
                              uploadSelection.files.length ? (
                                <BotRow
                                  title={botText(
                                    "清除选择，使用项目目录文件",
                                    "Clear selected files; use workspace files",
                                  )}
                                  onPress={() => setUploadSelection(null)}
                                />
                              ) : null}
                              <BotPrimaryButton
                                disabled={
                                  busy ||
                                  (!manualText.trim() && !stage.outputFiles?.length) ||
                                  (uploadSelection?.attemptId === stage.attempt.id &&
                                    uploadSelection.files.length > 0 &&
                                    uploadSelection.files.length !== stage.outputFiles?.length)
                                }
                                label={botText("提交人工成果", "Submit manual result")}
                                onPress={() =>
                                  void perform(async () => {
                                    await ops.submitWorkflowManual(id, {
                                      expectedRevision: run.revision,
                                      attemptId: stage.attempt!.id,
                                      text: manualText,
                                      uploads:
                                        uploadSelection?.attemptId === stage.attempt!.id
                                          ? uploadSelection.files
                                          : undefined,
                                    });
                                    setManualText("");
                                    setUploadSelection(null);
                                  })
                                }
                              />
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {!selectedTask && stage.state === "waiting_script" ? (
                        <>
                          {stage.script ? (
                            <>
                              <Text selectable>{JSON.stringify(stage.script.command)}</Text>
                              {stage.script.contractId ? (
                                <Text selectable style={{ color: theme.textSecondary }}>
                                  Script SHA256 {stage.script.contractId}
                                </Text>
                              ) : null}
                              <Text selectable>
                                {run.workspacePath} · {stage.script.timeoutMs} ms
                              </Text>
                              <BotPrimaryButton
                                disabled={busy}
                                label={botText("批准并执行 Script", "Approve and execute Script")}
                                onPress={() =>
                                  Alert.alert(
                                    botText("确认执行原生命令？", "Confirm native command?"),
                                    JSON.stringify(stage.script!.command) +
                                      "\n" +
                                      run.workspacePath,
                                    [
                                      { text: botText("返回", "Back"), style: "cancel" },
                                      {
                                        text: botText("执行", "Execute"),
                                        onPress: () =>
                                          void perform(() =>
                                            ops.controlWorkflowRun(
                                              id,
                                              "execute-script",
                                              run.revision,
                                            ),
                                          ),
                                      },
                                    ],
                                  )
                                }
                              />
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {showStage("artifacts") ? (
                        <View style={{ gap: 8 }}>
                          <Text style={styles.heading}>
                            {botText("阶段成果", "Stage deliverables")}
                            {stage.attempt?.artifacts?.length
                              ? " · " + stage.attempt.artifacts.length
                              : ""}
                          </Text>
                          {stage.attempt?.artifacts?.map((f, i) => (
                            <ArtifactPreview
                              key={f.path}
                              attemptId={stage.attempt!.id}
                              attempt={stage.attempt!}
                              stage={stage.name}
                              index={i}
                              path={f.path}
                              size={f.size}
                            />
                          ))}
                          {!stage.attempt?.artifacts?.length &&
                          !stage.attempt?.resultText &&
                          !stage.tasks?.length ? (
                            <Text style={{ fontSize: 13, color: theme.textSecondary }}>
                              {botText("暂无成果", "No deliverables yet")}
                            </Text>
                          ) : null}
                          {!stage.attempt?.artifacts?.length &&
                          !!stage.attempt?.resultText &&
                          stage.conversationId &&
                          stage.attempt.executorKind !== "aggregate" ? (
                            <Text style={{ fontSize: 13, color: theme.textSecondary }}>
                              {botText(
                                "文本成果已记录于节点会话",
                                "Text result is in the stage session",
                              )}
                            </Text>
                          ) : null}
                          {stage.attempt?.exitCode != null ? (
                            <WorkflowTechnicalDetails>
                              <Text selectable>
                                Exit code: {stage.attempt.exitCode}
                                {stage.attempt.stderr ? " · " + stage.attempt.stderr : ""}
                              </Text>
                            </WorkflowTechnicalDetails>
                          ) : null}
                        </View>
                      ) : null}
                      {showStage("artifacts") ? (
                        <>
                          {stage.attempt?.resultText &&
                          (stage.attempt.executorKind === "aggregate" ||
                            (!stage.conversationId && !stage.attempt.artifacts?.length)) ? (
                            <View style={styles.result}>
                              <Text style={styles.heading}>
                                {botText("成果", "Result")} · v{stage.attempt.ordinal}
                              </Text>
                              {stage.attempt.executorKind === "aggregate" ? (
                                <WorkflowAggregateResult
                                  key={stage.attempt.id}
                                  text={stage.attempt.resultText}
                                  digest={stage.attempt.resultDigest}
                                />
                              ) : (
                                <Text selectable>{stage.attempt.resultText}</Text>
                              )}
                            </View>
                          ) : null}
                        </>
                      ) : null}
                      {!selectedTask &&
                      ["waiting_review", "paused"].includes(run.state) &&
                      stage.state === "waiting_review" &&
                      stage.attempt?.resultDigest ? (
                        <View style={{ gap: 8, paddingVertical: 6 }}>
                          <Text style={styles.heading}>
                            {botText("验收操作", "Review actions")}
                          </Text>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                            <View style={{ flex: 1 }}>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={botText("驳回返工", "Reject for revision")}
                                disabled={busy}
                                style={({ pressed }) => ({
                                  minHeight: 44,
                                  justifyContent: "center",
                                  alignItems: "center",
                                  paddingHorizontal: 9,
                                  borderRadius: 10,
                                  borderWidth: 1,
                                  borderColor: theme.borderStrong,
                                  backgroundColor: pressed
                                    ? theme.backgroundSelected
                                    : theme.background,
                                })}
                                onPress={() => {
                                  setRejectOpen(!rejectOpen);
                                  setReason("");
                                }}
                              >
                                <Text style={{ color: theme.danger, fontWeight: "600" }}>
                                  {botText("驳回返工", "Reject for revision")}
                                </Text>
                              </Pressable>
                            </View>
                            <View style={{ flex: 1.3 }}>
                              <BotPrimaryButton
                                label={botText("通过并接力", "Approve and advance")}
                                disabled={busy || rejectOpen}
                                onPress={() =>
                                  void perform(async () => {
                                    await ops.decideWorkflowRun(id, {
                                      expectedRevision: run.revision,
                                      attemptId: stage.attempt!.id,
                                      resultDigest: stage.attempt!.resultDigest!,
                                      decision: "approve",
                                    });
                                    setSelectedStageId(undefined);
                                    setLinkedAttemptId(undefined);
                                    setFilePreview(undefined);
                                    setRejectOpen(false);
                                    scroll.current?.scrollTo({ y: 0, animated: false });
                                  })
                                }
                              />
                            </View>
                          </View>
                          {rejectOpen ? (
                            <View style={{ gap: 8 }}>
                              <TextInput
                                accessibilityLabel={botText("审核意见", "Review feedback")}
                                placeholder={botText(
                                  "填写驳回意见（必填）",
                                  "Enter reason (required)",
                                )}
                                placeholderTextColor={theme.textSecondary}
                                multiline
                                value={reason}
                                onChangeText={setReason}
                                style={[
                                  styles.input,
                                  {
                                    color: theme.text,
                                    backgroundColor: theme.backgroundElement,
                                    minHeight: 68,
                                    borderWidth: 1,
                                    borderColor: theme.borderSubtle,
                                    textAlignVertical: "top",
                                  },
                                ]}
                              />
                              <BotPrimaryButton
                                label={botText("确认驳回", "Confirm rejection")}
                                disabled={busy || !reason.trim()}
                                onPress={() =>
                                  void perform(async () => {
                                    await ops.decideWorkflowRun(id, {
                                      expectedRevision: run.revision,
                                      attemptId: stage.attempt!.id,
                                      resultDigest: stage.attempt!.resultDigest!,
                                      decision: "reject",
                                      reason: reason.trim(),
                                    });
                                    setRejectOpen(false);
                                  })
                                }
                              />
                            </View>
                          ) : null}
                          {run.state === "waiting_review" &&
                          stage.attempt.executorKind === "agent" &&
                          stage.conversationId ? (
                            <StageActionRow
                              title={botText("返回协作", "Return to collaboration")}
                              disabled={busy}
                              onPress={() =>
                                void perform(async () => {
                                  await ops.controlWorkflowRun(
                                    id,
                                    "return-collaboration",
                                    run.revision,
                                  );
                                  setRejectOpen(false);
                                  scroll.current?.scrollTo({ y: 0, animated: false });
                                })
                              }
                            />
                          ) : null}
                        </View>
                      ) : null}
                      {!selectedTask && !!stage.inputRefs?.length ? (
                        <StageInputFiles
                          run={run}
                          stage={stage}
                          open={inputsOpen}
                          onPress={() => setInputsOpen(!inputsOpen)}
                        />
                      ) : null}
                      {!selectedTask && (!stage.tasks?.length || stage.attempt) ? (
                        stageHasAcceptanceDetails(stage) ? (
                          <WorkflowDisclosure
                            title={botText("验收要求与记录", "Acceptance")}
                            subtitle={
                              stage.requireApproval
                                ? botText("人工验收", "Human approval")
                                : botText("自动门禁", "Automatic gate")
                            }
                            open={reviewOpen}
                            onPress={() => setReviewOpen(!reviewOpen)}
                          />
                        ) : (
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              paddingVertical: 12,
                              borderBottomWidth: StyleSheet.hairlineWidth,
                              borderBottomColor: theme.borderSubtle,
                            }}
                          >
                            <Text style={styles.heading}>
                              {botText("验收方式", "Acceptance method")}
                            </Text>
                            <Text style={{ color: theme.textSecondary, fontSize: 13 }}>
                              {stage.requireApproval
                                ? botText("人工验收", "Human approval")
                                : botText("自动门禁", "Automatic gate")}
                            </Text>
                          </View>
                        )
                      ) : null}
                      {showStage("review") && stageHasAcceptanceDetails(stage) ? (
                        <>
                          {stage.reviewer?.criteria ? (
                            <View style={styles.result}>
                              <Text style={{ fontWeight: "600" }}>
                                {botText("审核标准", "Review criteria")}
                              </Text>
                              <Text selectable>{stage.reviewer.criteria}</Text>
                            </View>
                          ) : null}
                          {stage.validatorId && !stage.attempt?.machineEvidence ? (
                            <Text style={{ color: theme.textSecondary, fontSize: 13 }}>
                              {botText("机器校验", "Machine validation")} ·{" "}
                              {botText("尚未执行", "Not run yet")}
                            </Text>
                          ) : null}
                          {stage.attempt?.machineEvidence ? (
                            <View style={styles.result}>
                              <Text style={styles.heading}>
                                {botText("机器校验", "Machine validation")} ·{" "}
                                {stage.attempt.machineEvidence.decision === "pass"
                                  ? botText("通过", "Passed")
                                  : botText("失败", "Failed")}
                              </Text>
                              <Text>
                                {stage.attempt.machineEvidence.validatorId} ·{" "}
                                {stage.attempt.machineEvidence.reason}
                              </Text>
                              <WorkflowTechnicalDetails>
                                <Text
                                  selectable
                                  style={{ fontSize: 11, color: theme.textSecondary }}
                                >
                                  SHA256 {stage.attempt.machineEvidence.targetDigest}
                                </Text>
                              </WorkflowTechnicalDetails>
                            </View>
                          ) : null}
                          {stage.attempt?.review ? (
                            <View style={styles.result}>
                              <Text style={styles.heading}>
                                {botText("独立 Reviewer 审核", "Independent Reviewer review")} ·{" "}
                                {stage.attempt.review.decision
                                  ? stage.attempt.review.decision === "pass"
                                    ? botText("通过", "Passed")
                                    : botText("驳回", "Rejected")
                                  : stage.attempt.review.phase}
                              </Text>
                              {stage.attempt.review.reason ? (
                                <Text>{stage.attempt.review.reason}</Text>
                              ) : null}
                              <WorkflowTechnicalDetails>
                                <Text
                                  selectable
                                  style={{ fontSize: 11, color: theme.textSecondary }}
                                >
                                  SHA256 {stage.attempt.review.targetDigest}
                                </Text>
                              </WorkflowTechnicalDetails>
                              {stage.attempt.review.threadId ? (
                                <BotRow
                                  title={botText("查看 Reviewer 会话", "View Reviewer session")}
                                  onPress={() =>
                                    router.push({
                                      pathname: "/bot-chat/[conversationId]",
                                      params: {
                                        conversationId: stage.attempt!.review!.conversationId,
                                        fromWorkflowRunId: id,
                                      },
                                    })
                                  }
                                />
                              ) : null}
                            </View>
                          ) : null}
                          {stage.requireApproval && stage.attempt?.decision ? (
                            <View
                              style={{
                                paddingVertical: 10,
                                gap: 4,
                                borderBottomWidth: StyleSheet.hairlineWidth,
                                borderBottomColor: theme.borderSubtle,
                              }}
                            >
                              <Text
                                style={{
                                  fontWeight: "600",
                                  color:
                                    stage.attempt.decision === "approve"
                                      ? theme.success
                                      : theme.danger,
                                }}
                              >
                                {botText("人工验收", "Human approval")} ·{" "}
                                {stage.attempt.decision === "approve"
                                  ? botText("已通过", "Accepted")
                                  : botText("已驳回", "Rejected")}{" "}
                                · v{stage.attempt.ordinal}
                              </Text>
                              {stage.attempt.reason ? (
                                <Text style={{ fontSize: 13 }}>{stage.attempt.reason}</Text>
                              ) : null}
                            </View>
                          ) : null}
                        </>
                      ) : null}
                      {!selectedTask ? (
                        <>
                          {(stage.state === "rejected" || stage.state === "failed") &&
                          run.state === "blocked" &&
                          stage.attempt?.executorKind === "aggregate" ? (
                            <BotPrimaryButton
                              label={
                                stage.attempt?.executorKind === "aggregate"
                                  ? botText(
                                      "重新汇总（不重跑任务）",
                                      "Re-aggregate without rerunning tasks",
                                    )
                                  : botText("重新执行", "Retry stage")
                              }
                              disabled={busy}
                              onPress={() =>
                                void perform(() =>
                                  ops.controlWorkflowRun(id, "retry", run.revision),
                                )
                              }
                            />
                          ) : null}
                        </>
                      ) : null}
                      {showStage("logs") &&
                      (stage.attempt ||
                        stage.tasks?.length ||
                        (focusedStageId === stage.id && focusedAttemptId)) ? (
                        <StageHistory
                          runId={id}
                          stageId={stage.id}
                          revision={run.revision}
                          focusedAttemptId={
                            focusedStageId === stage.id ? focusedAttemptId : undefined
                          }
                          currentAttemptId={stage.attempt?.id}
                        />
                      ) : null}
                    </View>
                  ) : null,
                )}
              </>
            ) : null}
          </ScrollView>
          {desktop && filePreview && (
            <ScrollView
              style={{
                width: Math.min(420, Math.max(300, width * 0.34)),
                flexGrow: 0,
                flexShrink: 0,
                borderLeftWidth: StyleSheet.hairlineWidth,
                borderLeftColor: theme.borderSubtle,
                backgroundColor: theme.background,
              }}
              contentContainerStyle={{ padding: 14, gap: 12 }}
            >
              <BotRow
                compact
                title={botText("关闭预览", "Close preview")}
                onPress={() => setFilePreview(undefined)}
              />
              <WorkflowArtifactScreen
                key={(filePreview.materialRunId ?? filePreview.attemptId) + ":" + filePreview.index}
                {...filePreview}
                embedded
              />
            </ScrollView>
          )}
        </View>
      </BotPage>
    </RunFilePreviewContext.Provider>
  );
}
type RunFilePreview = {
  attemptId: string;
  materialRunId?: string;
  index: number;
  stage?: string;
  version?: string;
  status?: string;
};
const RunFilePreviewContext = createContext<((preview: RunFilePreview) => void) | undefined>(
  undefined,
);

function stageHasAcceptanceDetails(stage: WorkflowLightRun["stages"][number]) {
  return !!(
    stage.reviewer?.criteria ||
    stage.validatorId ||
    stage.attempt?.machineEvidence ||
    stage.attempt?.review ||
    stage.attempt?.decision
  );
}

function StageActionRow({
  title,
  onPress,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        minHeight: 44,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.borderSubtle,
        backgroundColor: pressed ? theme.backgroundSelected : theme.background,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Text style={{ flex: 1, fontSize: 14, color: theme.text }}>{title}</Text>
      <Icon name="chevronRight" size={17} tintColor={theme.textSecondary} />
    </Pressable>
  );
}

function workflowFailureMessage(reason: string, state: string) {
  if (reason.includes("Execution ended without verified terminal response"))
    return botText(
      "执行结束，尚未确认原会话终态。",
      "Execution ended; original session terminal state is unverified.",
    );
  if (reason.includes("Turn failed or required output was unavailable"))
    return botText(
      "本次执行失败或未生成要求的成果。",
      "Execution failed or required deliverables were unavailable.",
    );
  return state === "rejected"
    ? botText("本阶段待返工，请查看验收意见。", "Stage requires revision; see review feedback.")
    : state === "blocked"
      ? botText("需要核对原执行状态。", "Original execution needs reconciliation.")
      : botText("本阶段执行失败，请查看原因。", "Stage failed; view details.");
}

function StageInputFiles({
  run,
  stage,
  open,
  onPress,
}: {
  run: WorkflowLightRun;
  stage: WorkflowLightRun["stages"][number];
  open: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const indexes = [...new Set((stage.inputRefs ?? []).map((r) => r.sourceStageIndex))];
  const groups = indexes.map((index) => {
    const source = run.stages[index];
    const refs = (stage.inputRefs ?? []).filter((r) => r.sourceStageIndex === index);
    const accepted = source?.state === "accepted" ? source.attempt : undefined;
    const files = (accepted?.artifacts ?? []).flatMap((file, i) =>
      refs.some((r) => !r.path || r.path === file.path) ? [{ file, i }] : [],
    );
    return { index, source, accepted, files, refs };
  });
  const count = groups.reduce((n, g) => n + g.files.length, 0);
  return (
    <View style={{ gap: 6 }}>
      <WorkflowDisclosure
        title={
          botText("阶段输入", "Stage inputs") + " · " + count + " " + botText("个文件", "files")
        }
        open={open}
        onPress={onPress}
      />
      {open
        ? groups.map(({ index, source, accepted, files, refs }) => (
            <View key={index} style={{ gap: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: theme.textSecondary }}>
                {source?.name ?? botText("上游阶段", "Upstream stage")}
              </Text>
              {files.map(({ file, i }) => (
                <ArtifactPreview
                  key={file.path}
                  attemptId={accepted!.id}
                  attempt={accepted!}
                  stage={source?.name}
                  index={i}
                  path={file.path}
                  size={file.size}
                />
              ))}
              {refs
                .filter((r) => r.path && !files.some((f) => f.file.path === r.path))
                .map((r) => (
                  <Text key={r.path} style={{ fontSize: 12, color: theme.textSecondary }}>
                    {r.path} · {botText("未取得已验收文件", "Accepted file unavailable")}
                  </Text>
                ))}
              {refs.some((r) => !r.path) && accepted?.resultText && !accepted.artifacts?.length ? (
                <WorkflowTechnicalDetails>
                  <Text selectable>{accepted.resultText}</Text>
                </WorkflowTechnicalDetails>
              ) : null}
            </View>
          ))
        : null}
    </View>
  );
}

function WorkflowTechnicalDetails({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
      >
        <Text style={{ fontSize: 11, color: theme.textSecondary }}>
          {open
            ? botText("收起技术详情", "Hide details")
            : botText("技术详情 ›", "Technical details ›")}
        </Text>
      </Pressable>
      {open ? (
        <View style={{ padding: 8, borderRadius: 8, backgroundColor: theme.backgroundElement }}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

function WorkflowDisclosure({
  title,
  subtitle,
  open,
  onPress,
}: {
  title: string;
  subtitle?: string;
  open: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={title}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.borderSubtle,
      }}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontSize: 16, fontWeight: "600" }}>{title}</Text>
        {subtitle ? (
          <Text style={{ fontSize: 12, color: theme.textSecondary }}>{subtitle}</Text>
        ) : null}
      </View>
      <Icon name={open ? "expand" : "chevronRight"} size={18} tintColor={theme.textSecondary} />
    </Pressable>
  );
}

export function WorkflowInputMaterialRows({
  run,
}: {
  run: Pick<WorkflowLightRun, "id" | "materialRefs">;
}) {
  const router = useDesktopPaneRouter();
  const theme = useTheme();
  const openPreview = useContext(RunFilePreviewContext);
  return (
    <View style={{ gap: 4 }}>
      {run.materialRefs?.map((material, index) => (
        <BotRow
          key={material.path}
          compact
          title={material.path.split("/").at(-1) ?? material.path}
          subtitle={material.path + " · " + formatArtifactSize(material.size)}
          leading={<Icon name="file" size={19} tintColor={theme.textSecondary} />}
          onPress={() =>
            openPreview
              ? openPreview({
                  attemptId: "",
                  materialRunId: run.id,
                  index,
                  stage: botText("输入材料", "Input material"),
                })
              : router.push(
                  ("/workflow-artifact?" +
                    new URLSearchParams({
                      materialRunId: run.id,
                      index: String(index),
                      stage: botText("输入材料", "Input material"),
                    }).toString()) as Href,
                )
          }
        />
      ))}
    </View>
  );
}

type ArtifactAttempt = NonNullable<WorkflowLightRun["stages"][number]["attempt"]>;
function artifactStatus(a: Pick<ArtifactAttempt, "supersededAt" | "decision" | "phase">) {
  return a.supersededAt
    ? botText("已失效", "Superseded")
    : a.decision === "approve"
      ? botText("已通过", "Accepted")
      : a.decision === "reject"
        ? botText("已驳回", "Rejected")
        : a.phase === "terminal"
          ? botText("待验收", "Awaiting review")
          : botText("已登记", "Registered");
}

function openWorkflowArtifact(
  router: ReturnType<typeof useDesktopPaneRouter>,
  attemptId: string,
  index: number,
  stage?: string,
  attempt?: Pick<ArtifactAttempt, "ordinal" | "supersededAt" | "decision" | "phase">,
) {
  const params = new URLSearchParams({ attemptId, index: String(index) });
  if (stage) params.set("stage", stage);
  if (attempt) {
    params.set("version", "v" + attempt.ordinal);
    params.set("status", artifactStatus(attempt));
  }
  router.push(("/workflow-artifact?" + params.toString()) as Href);
}
function ArtifactPreview({
  attemptId,
  index,
  path,
  size,
  label,
  stage,
  attempt,
  onOpen,
  selected = false,
}: {
  attemptId: string;
  index: number;
  path: string;
  size: number;
  label?: string;
  stage?: string;
  attempt?: Pick<ArtifactAttempt, "ordinal" | "supersededAt" | "decision" | "phase">;
  onOpen?: () => void;
  selected?: boolean;
}) {
  const router = useDesktopPaneRouter();
  const theme = useTheme();
  const kind = artifactViewKind(path),
    name = label ?? path.split("/").at(-1) ?? path;
  const version = attempt ? "v" + attempt.ordinal : undefined;
  const status = attempt ? artifactStatus(attempt) : undefined;
  const subtitle = [
    path.includes("/") ? path : undefined,
    formatArtifactSize(size),
    version,
    status,
  ]
    .filter(Boolean)
    .join(" · ");
  const openPreview = useContext(RunFilePreviewContext);
  const open =
    onOpen ??
    (() =>
      openPreview
        ? openPreview({ attemptId, index, stage, version, status })
        : openWorkflowArtifact(router, attemptId, index, stage, attempt));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={botText("预览成果", "Preview artifact") + " " + path}
      onPress={open}
      accessibilityState={{ selected }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        minHeight: 54,
        paddingVertical: 8,
        paddingHorizontal: 4,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.borderSubtle,
        backgroundColor: pressed || selected ? theme.backgroundSelected : theme.background,
      })}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 8,
          backgroundColor: theme.backgroundElement,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon
          name={kind === "image" ? "attach" : "file"}
          size={19}
          tintColor={theme.textSecondary}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={2} style={{ fontWeight: "600", fontSize: 14 }}>
          {name}
        </Text>
        <Text numberOfLines={2} style={{ fontSize: 12, color: theme.textSecondary }}>
          {subtitle}
        </Text>
      </View>
      <Icon name="chevronRight" size={16} tintColor={theme.textSecondary} />
    </Pressable>
  );
}

function RunEventHistory({
  id,
  revision,
  stageNames,
  initiallyOpen = false,
}: {
  id: string;
  revision: number;
  stageNames: Record<string, string>;
  initiallyOpen?: boolean;
}) {
  const server = getCodexRelayCacheIdentity(),
    theme = useTheme();
  const ops = useComputerOperations({ listWorkflowRunEvents });
  const [open, setOpen] = useState(initiallyOpen),
    [before, setBefore] = useState<number | undefined>();
  const [expanded, setExpanded] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ["workflow-run-events", server, id, revision, before],
    queryFn: () => ops.listWorkflowRunEvents(id, before),
    enabled: open,
    refetchInterval: open && !before ? 3000 : false,
  });
  const zh = botText("zh", "en") === "zh";
  return (
    <View style={{ gap: 8 }}>
      <WorkflowDisclosure
        title={botText("运行与审批历史", "Run and approval history")}
        subtitle={botText(
          "按时间查看执行、审批与状态变化",
          "Execution, approvals and status changes",
        )}
        open={open}
        onPress={() => {
          setOpen(!open);
          setBefore(undefined);
          setExpanded(null);
        }}
      />
      {open && q.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
      {open && q.error ? (
        <Pressable onPress={() => void q.refetch()}>
          <Text style={{ color: theme.danger }}>
            {botError(q.error)} · {botText("重试", "Retry")}
          </Text>
        </Pressable>
      ) : null}
      {open && q.data?.events.length === 0 ? (
        <Text style={{ padding: 10, color: theme.textSecondary }}>
          {botText("暂无运行记录", "No activity yet")}
        </Text>
      ) : null}
      {open &&
        q.data?.events.map((e, i) => {
          const item = formatWorkflowEvent(e, stageNames, zh);
          const color =
            item.tone === "success"
              ? theme.success
              : item.tone === "danger"
                ? theme.danger
                : item.tone === "active"
                  ? theme.accent
                  : theme.textSecondary;
          return (
            <View key={e.id} style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ width: 18, alignItems: "center" }}>
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    marginTop: 6,
                    backgroundColor: color,
                  }}
                />
                {i < (q.data?.events.length ?? 0) - 1 ? (
                  <View
                    style={{ width: 1, flex: 1, backgroundColor: theme.borderSubtle, marginTop: 3 }}
                  />
                ) : null}
              </View>
              <View style={{ flex: 1, minWidth: 0, paddingBottom: 14, gap: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                  <Text style={{ fontWeight: "600", fontSize: 14, flex: 1 }}>{item.title}</Text>
                  <Text style={{ fontSize: 11, color: theme.textSecondary, paddingTop: 2 }}>
                    {item.time}
                  </Text>
                </View>
                {item.stage ? (
                  <Text style={{ fontSize: 12, color: theme.textSecondary }}>{item.stage}</Text>
                ) : null}
                {item.reason ? <Text style={{ fontSize: 13 }}>{item.reason}</Text> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: expanded === e.id }}
                  onPress={() => setExpanded(expanded === e.id ? null : e.id)}
                >
                  <Text style={{ fontSize: 11, color: theme.textSecondary }}>
                    {expanded === e.id
                      ? botText("收起技术详情", "Hide details")
                      : botText("技术详情 ›", "Technical details ›")}
                  </Text>
                </Pressable>
                {expanded === e.id ? (
                  <View
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      backgroundColor: theme.backgroundElement,
                      gap: 4,
                    }}
                  >
                    <Text selectable style={{ fontSize: 11, color: theme.textSecondary }}>
                      {e.createdAt} · {botText("修订", "Revision")} {e.revision} · {e.type}
                    </Text>
                    {e.fromState || e.toState ? (
                      <Text selectable style={{ fontSize: 11, color: theme.textSecondary }}>
                        {e.fromState ?? "—"} → {e.toState ?? "—"}
                      </Text>
                    ) : null}
                    {e.detail ? (
                      <Text selectable style={{ fontSize: 11, color: theme.textSecondary }}>
                        {JSON.stringify(e.detail, null, 2)}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}
      {open && q.data?.nextBefore ? (
        <BotRow
          compact
          title={botText("更早记录", "Older events")}
          onPress={() => {
            setBefore(q.data!.nextBefore!);
            setExpanded(null);
          }}
        />
      ) : null}
      {open && before ? (
        <BotRow
          compact
          title={botText("最新记录", "Latest events")}
          onPress={() => {
            setBefore(undefined);
            setExpanded(null);
          }}
        />
      ) : null}
    </View>
  );
}

function StageHistory({
  runId,
  stageId,
  revision,
  focusedAttemptId,
  currentAttemptId,
  taskKey,
}: {
  runId: string;
  stageId: string;
  revision: number;
  focusedAttemptId?: string;
  currentAttemptId?: string;
  taskKey?: string;
}) {
  const router = useDesktopPaneRouter();
  const server = getCodexRelayCacheIdentity();
  const ops = useComputerOperations({ listWorkflowAttempts });
  const [open, setOpen] = useState(!!focusedAttemptId);
  const q = useQuery({
    queryKey: ["workflow-stage-history", server, stageId, revision],
    queryFn: () => ops.listWorkflowAttempts(stageId),
    enabled: open,
  });
  return (
    <View>
      <WorkflowDisclosure
        title={botText("历史版本", "View history")}
        open={open}
        onPress={() => setOpen(!open)}
      />
      {open && q.isLoading ? <ActivityIndicator /> : null}
      {open && q.error ? (
        <Text onPress={() => void q.refetch()}>
          {botError(q.error)} · {botText("重试", "Retry")}
        </Text>
      ) : null}
      {open && q.data ? (
        <WorkflowAttemptHistory
          attempts={taskKey ? q.data.filter((a) => a.taskKey === taskKey) : q.data}
          currentAttemptId={currentAttemptId}
          focusedAttemptId={focusedAttemptId}
          renderDetails={(a) => (
            <View>
              {a.conversationId ? (
                <BotRow
                  title={botText("查看关联历史会话", "Open linked session")}
                  onPress={() =>
                    router.push({
                      pathname: "/bot-chat/[conversationId]",
                      params: { conversationId: a.conversationId!, fromWorkflowRunId: runId },
                    })
                  }
                />
              ) : null}
              {a.artifacts?.map((artifact, index) => (
                <ArtifactPreview
                  key={artifact.path}
                  attemptId={a.id}
                  attempt={a}
                  index={index}
                  path={artifact.path}
                  size={artifact.size}
                  label={"v" + a.ordinal + " · " + artifact.path}
                />
              ))}
            </View>
          )}
        />
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 38, gap: 12 },
  heading: { fontSize: 16, fontWeight: "600" },
  stageSection: { gap: 8, paddingVertical: 4 },
  card: { padding: 14, borderRadius: 14, gap: 10 },
  result: { gap: 8 },
  input: { padding: 10, borderRadius: 10, minHeight: 44 },
});
