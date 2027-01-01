import { BotPrimaryButton, BotRow, botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { Alert } from "@/lib/platform-alert";
import {
  WORKFLOW_MANUAL_UPLOAD_TOTAL_MAX_BYTES,
  type WorkflowLightRun,
} from "codex-relay/api-schema";
import { TextInput, View } from "react-native";
import { styles } from "./WorkflowRunPrimitives";
import { pickManualUpload } from "./manual-upload-picker";
import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";

export function WorkflowStageExecutorActions({
  busy,
  manualText,
  commands,
  perform,
  run,
  selectedTask,
  setManualText,
  setUploadSelection,
  showStage,
  stage,
  theme,
  uploadSelection,
}: Pick<
  WorkflowRunDetailController,
  | "busy"
  | "manualText"
  | "commands"
  | "perform"
  | "selectedTask"
  | "setManualText"
  | "setUploadSelection"
  | "showStage"
  | "theme"
  | "uploadSelection"
> & { run: WorkflowLightRun } & { stage: WorkflowLightRun["stages"][number] }) {
  return (
    <>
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
                style={[styles.input, { color: theme.text, backgroundColor: theme.background }]}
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
                          const files = [...old.filter((f) => f.path !== path), upload];
                          if (
                            files.reduce(
                              (n, f) =>
                                n +
                                (f.base64.length * 3) / 4 -
                                (f.base64.endsWith("==") ? 2 : f.base64.endsWith("=") ? 1 : 0),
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
              {uploadSelection?.attemptId === stage.attempt.id && uploadSelection.files.length ? (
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
                    await commands.submitWorkflowManual({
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
                    JSON.stringify(stage.script!.command) + "\n" + run.workspacePath,
                    [
                      { text: botText("返回", "Back"), style: "cancel" },
                      {
                        text: botText("执行", "Execute"),
                        onPress: () =>
                          void perform(() => commands.controlWorkflowRun("execute-script")),
                      },
                    ],
                  )
                }
              />
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}
