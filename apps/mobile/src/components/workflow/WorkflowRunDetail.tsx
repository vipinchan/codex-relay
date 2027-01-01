import {
  BotPage,
  BotPreviewTabs,
  BotPrimaryButton,
  BotRow,
  botError,
  botText,
} from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { WorkflowArtifactScreen } from "./WorkflowArtifactScreen";
import { WorkflowInstanceFiles } from "./WorkflowInstanceFiles";
import { WorkflowInstanceSettings } from "./WorkflowInstanceSettings";
import { RunFilePreviewContext } from "./WorkflowRunArtifacts";
import { RunEventHistory, StageHistory } from "./WorkflowRunHistory";
import { styles } from "./WorkflowRunPrimitives";
import { WorkflowStageDetails } from "./WorkflowStageDetails";
import { WorkflowStageOverview } from "./WorkflowStageOverview";
import { WorkflowStageProgress } from "./WorkflowStageProgress";
import { WorkflowStageSidebar } from "./WorkflowStageSidebar";
import {
  useWorkflowRunDetailController,
  type WorkflowRunDetailProps,
} from "./useWorkflowRunDetailController";
export { WorkflowInputMaterialRows } from "./WorkflowRunArtifacts";

export function WorkflowRunDetail(props: WorkflowRunDetailProps) {
  const { page, panels } = useWorkflowRunDetailController(props);
  const {
    back,
    busy,
    desktop,
    error,
    filePreview,
    historyOnly,
    id,
    instanceOpen,
    instanceTab,
    linkedAttemptId,
    openInstance,
    commands,
    perform,
    q,
    reviewOwner,
    run,
    scroll,
    selectedTask,
    setFilePreview,
    setInstanceTab,
    stageSelection,
    theme,
    width,
  } = page;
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
          <WorkflowStageSidebar {...panels.sidebar} />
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
                <WorkflowStageProgress {...panels.progress} run={run} />
                {!instanceOpen && !selectedTask && run.state === "draft" && (
                  <BotPrimaryButton
                    label={botText("启动 Pipeline", "Start Pipeline")}
                    disabled={busy}
                    onPress={() => void perform(() => commands.controlWorkflowRun("start"))}
                  />
                )}
                {!instanceOpen &&
                  !selectedTask &&
                  ["paused", "pause_requested"].includes(run.state) && (
                    <BotPrimaryButton
                      label={botText("恢复工作流", "Resume workflow")}
                      disabled={busy}
                      onPress={() => void perform(() => commands.controlWorkflowRun("resume"))}
                    />
                  )}
                <WorkflowStageOverview {...panels.overview} run={run} />
                <WorkflowInstanceSettings {...panels.settings} run={run} />
                <WorkflowInstanceFiles {...panels.files} run={run} />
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
                <WorkflowStageDetails
                  {...panels.stageDetails}
                  run={run}
                  panels={panels.stageChildren}
                />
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
