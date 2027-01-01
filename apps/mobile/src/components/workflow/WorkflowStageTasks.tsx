import { BotPrimaryButton, BotRow, botText } from "@/components/bots/bot-ui";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { Pressable, TextInput, View } from "react-native";
import { ArtifactPreview } from "./WorkflowRunArtifacts";
import { StageHistory } from "./WorkflowRunHistory";
import { stageLabels, styles } from "./WorkflowRunPrimitives";
import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";
import { filterWorkflowTasks, workflowTaskCounts } from "./workflow-run-filter";

export function WorkflowStageTasks({
  busy,
  focusedAttemptId,
  focusedTaskId,
  id,
  commands,
  perform,
  router,
  run,
  scroll,
  selectedTask,
  setFilePreview,
  setLinkedAttemptId,
  setSelectedStageId,
  setSelectedTaskId,
  setTaskFilters,
  setTaskReasons,
  stage,
  taskFilters,
  taskReasons,
  theme,
}: Pick<
  WorkflowRunDetailController,
  | "busy"
  | "focusedAttemptId"
  | "focusedTaskId"
  | "id"
  | "commands"
  | "perform"
  | "router"
  | "scroll"
  | "selectedTask"
  | "setFilePreview"
  | "setLinkedAttemptId"
  | "setSelectedStageId"
  | "setSelectedTaskId"
  | "setTaskFilters"
  | "setTaskReasons"
  | "taskFilters"
  | "taskReasons"
  | "theme"
> & { run: WorkflowLightRun } & { stage: WorkflowLightRun["stages"][number] }) {
  return stage.tasks?.length ? (
    <View style={{ gap: 10 }}>
      {!selectedTask && (
        <>
          <Text style={styles.heading}>
            {stage.fanout?.sessionMode === "shared"
              ? botText("共用会话子任务", "Shared-session tasks")
              : botText("并行子任务", "Parallel tasks")}{" "}
            · {stage.tasks.filter((t) => t.state === "accepted").length}/{stage.tasks.length}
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
                  onPress={() => setTaskFilters((old) => ({ ...old, [stage.id]: filter }))}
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
          {!filterWorkflowTasks(stage.tasks, taskFilters[stage.id] ?? "all").length ? (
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
            subtitle={(task.attempt?.artifacts?.length ?? 0) + " " + botText("份产物", "files")}
            trailing={
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text
                  style={{
                    fontSize: 12,
                    color: task.state === "accepted" ? theme.success : theme.textSecondary,
                  }}
                >
                  {stageLabels[task.state] ? botText(...stageLabels[task.state]) : task.state}
                </Text>
                <Icon name="chevronRight" size={16} tintColor={theme.textSecondary} />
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
              {stageLabels[task.state] ? botText(...stageLabels[task.state]) : task.state}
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
            {task.attempt?.resultText && !task.conversationId && !task.attempt.artifacts?.length ? (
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
                {task.attempt.machineEvidence.decision} · {task.attempt.machineEvidence.reason}
              </Text>
            ) : null}
            {task.attempt?.review ? (
              <>
                <Text>
                  Reviewer · {task.attempt.review.decision ?? task.attempt.review.phase} ·{" "}
                  {task.attempt.review.reason ?? ""}
                </Text>
                {task.attempt.review.threadId ? (
                  <BotRow
                    title={botText("查看 Reviewer 会话", "View Reviewer session")}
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
              focusedAttemptId={focusedTaskId === task.id ? focusedAttemptId : undefined}
            />
            {task.attempt?.reason ? (
              <Text style={{ color: theme.textSecondary }}>{task.attempt.reason}</Text>
            ) : null}
            {task.state === "waiting_review" &&
            task.attempt?.resultDigest &&
            ["running", "waiting_review", "blocked", "paused", "pause_requested"].includes(
              run.state,
            ) ? (
              <>
                <TextInput
                  accessibilityLabel={task.key + " 审核意见"}
                  placeholder={botText("驳回意见", "Rejection reason")}
                  value={taskReasons[task.id] ?? ""}
                  onChangeText={(value) =>
                    setTaskReasons((prev) => ({ ...prev, [task.id]: value }))
                  }
                  style={[styles.input, { color: theme.text, backgroundColor: theme.background }]}
                />
                <BotPrimaryButton
                  label={botText("通过本任务", "Approve task")}
                  disabled={busy}
                  onPress={() =>
                    void perform(async () => {
                      await commands.decideWorkflowRun({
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
                        await commands.controlWorkflowRun("return-collaboration", task.id);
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
                      commands.decideWorkflowRun({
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
                title={botText("仅返工此已验收任务", "Rework this accepted task only")}
                disabled={busy}
                onPress={() =>
                  void perform(() => commands.controlWorkflowRun("rework-task", task.id))
                }
              />
            ) : null}
            {["failed", "rejected"].includes(task.state) && run.state === "blocked" ? (
              <BotRow
                title={botText("仅重试本任务", "Retry only this task")}
                disabled={busy}
                onPress={() =>
                  void perform(() => commands.controlWorkflowRun("retry-task", task.id))
                }
              />
            ) : null}
            {task.state === "blocked" &&
            ((task.attempt?.threadId && task.attempt.turnId) ||
              (task.attempt?.review?.threadId && task.attempt.review.turnId)) ? (
              <BotRow
                title={botText("核对原任务执行", "Reconcile original task")}
                disabled={busy}
                onPress={() =>
                  void perform(() => commands.controlWorkflowRun("reconcile", task.id))
                }
              />
            ) : null}
          </View>
        ),
      )}
    </View>
  ) : null;
}
