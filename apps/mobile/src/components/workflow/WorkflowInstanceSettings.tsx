import { BotPrimaryButton, BotRow, botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { Alert } from "@/lib/platform-alert";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { TextInput, View } from "react-native";
import { workflowStateLabel } from "./workflow-presentation";
import { styles } from "./WorkflowRunPrimitives";
import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";

export function WorkflowInstanceSettings({
  busy,
  confirmCancel,
  editDescription,
  editName,
  instanceOpen,
  instanceTab,
  manageOpen,
  commands,
  perform,
  router,
  run,
  setEditDescription,
  setEditName,
  setInstanceTab,
  theme,
}: Pick<
  WorkflowRunDetailController,
  | "busy"
  | "confirmCancel"
  | "editDescription"
  | "editName"
  | "instanceOpen"
  | "instanceTab"
  | "manageOpen"
  | "commands"
  | "perform"
  | "router"
  | "setEditDescription"
  | "setEditName"
  | "setInstanceTab"
  | "theme"
> & { run: WorkflowLightRun }) {
  return instanceOpen && instanceTab === "settings" ? (
    <>
      <Text style={styles.heading}>
        {workflowStateLabel(run.state, botText)} ·{" "}
        {run.templateName ?? botText("工作流模板", "Template")} · v{run.templateVersion}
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
            onPress={() => void perform(() => commands.controlWorkflowRun("start"))}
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
          onPress={() => void perform(() => commands.controlWorkflowRun("pause"))}
        />
      ) : null}
      {["paused", "pause_requested"].includes(run.state) ? (
        <BotPrimaryButton
          disabled={busy}
          label={botText("恢复工作流", "Resume workflow")}
          onPress={() => void perform(() => commands.controlWorkflowRun("resume"))}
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
          subtitle={botText("正在执行的 Turn 由 Codex 停止", "Codex interrupts the active Turn")}
          onPress={confirmCancel}
        />
      ) : null}
      {manageOpen ? (
        <View style={styles.result}>
          <Text style={{ fontWeight: "600" }}>{botText("实例名称", "Instance name")}</Text>
          <TextInput
            accessibilityLabel="实例名称"
            editable={!run.archivedAt && !busy}
            value={editName}
            onChangeText={setEditName}
            style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
          />
          <Text style={{ fontWeight: "600" }}>{botText("实例说明", "Description")}</Text>
          <TextInput
            accessibilityLabel="实例说明"
            editable={!run.archivedAt && !busy}
            multiline
            maxLength={2000}
            value={editDescription}
            onChangeText={setEditDescription}
            style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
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
                  commands.updateWorkflowRunMetadata({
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
                          commands.setWorkflowRunArchived({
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
          <Text style={styles.heading}>{botText("冻结执行配置", "Frozen execution plan")}</Text>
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
                    {label}: {b.name} · {b.model ?? botText("Codex 默认", "Codex default")} ·{" "}
                    {b.reasoningEffort ?? botText("默认推理", "Default effort")} · {b.runtimeMode}
                  </Text>
                ) : null,
              )}
              {s.script ? (
                <Text selectable>
                  {botText("已登记脚本", "Registered script")}: {JSON.stringify(s.script.command)} ·{" "}
                  {s.script.timeoutMs} ms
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
                {botText("自动返工上限", "Auto rework limit")} {s.autoReworkLimit ?? 0}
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
  ) : null;
}
