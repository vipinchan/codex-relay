import { createWorkflowRunDetailModel } from "./workflow-run-view-model";
import { bindWorkflowRunCommands } from "./workflow-run-commands";
import { botError, botText } from "@/components/bots/bot-ui";
import { useDesktopPaneRouter } from "@/components/chat/desktop-pane-router";
import { shouldShowDesktopNavigation } from "@/components/chat/workspace-layout";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useTheme } from "@/hooks/use-theme";
import {
  applyWorkflowRevision,
  controlWorkflowRun,
  decideWorkflowRun,
  getCodexRelayCacheIdentity,
  getWorkflowRun,
  previewWorkflowRevision,
  setWorkflowRunArchived,
  submitWorkflowManual,
  updateWorkflowRunMetadata,
} from "@/lib/codex-relay-api";
import { Alert } from "@/lib/platform-alert";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type WorkflowManualUpload, type WorkflowRevisionPreview } from "codex-relay/api-schema";
import { useEffect, useRef, useState } from "react";
import { ScrollView, useWindowDimensions } from "react-native";
import { type WorkflowTaskFilter } from "./workflow-run-filter";
import { currentWorkflowStage, selectedWorkflowTask } from "./workflow-run-layout";
import type { RunFilePreview } from "./WorkflowRunArtifacts";
export type WorkflowRunDetailProps = {
  id: string;
  focusedStageId?: string;
  focusedTaskId?: string;
  focusedAttemptId?: string;
  focusedReview?: boolean;
};
function useWorkflowRunDetailState({
  id,
  focusedStageId,
  focusedTaskId,
  focusedAttemptId,
  focusedReview,
}: WorkflowRunDetailProps) {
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
  const commands = bindWorkflowRunCommands(ops, id, run?.revision);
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
          onPress: () => void perform(() => commands.controlWorkflowRun("cancel")),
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
  return {
    artifactsOpen,
    back,
    busy,
    confirmCancel,
    desktop,
    editDescription,
    editName,
    error,
    filePreview,
    focusedAttemptId,
    focusedStageId,
    focusedTaskId,
    historyOnly,
    id,
    inputsOpen,
    instanceOpen,
    instanceTab,
    instructionOpen,
    linkedAttemptId,
    manageOpen,
    manualText,
    openInstance,
    commands,
    perform,
    q,
    reason,
    rejectOpen,
    reviewOpen,
    reviewOwner,
    revisionNote,
    revisionPlan,
    router,
    run,
    scroll,
    selectStage,
    selectedStageId,
    selectedTask,
    setEditDescription,
    setEditName,
    setFilePreview,
    setInputsOpen,
    setInstanceTab,
    setInstructionOpen,
    setLinkedAttemptId,
    setManualText,
    setReason,
    setRejectOpen,
    setReviewOpen,
    setRevisionNote,
    setRevisionPlan,
    setSelectedStageId,
    setSelectedTaskId,
    setStagesOpen,
    setTaskFilters,
    setTaskReasons,
    setUploadSelection,
    showStage,
    stageSelection,
    stagesOpen,
    taskFilters,
    taskReasons,
    theme,
    uploadSelection,
    width,
  };
}
export type WorkflowRunDetailController = ReturnType<typeof useWorkflowRunDetailState>;

export function useWorkflowRunDetailController(props: WorkflowRunDetailProps) {
  return createWorkflowRunDetailModel(useWorkflowRunDetailState(props));
}
