import { BotPrimaryButton, botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { Pressable, TextInput, View } from "react-native";
import { StageActionRow, styles } from "./WorkflowRunPrimitives";
import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";

export function WorkflowStageReviewActions({
  busy,
  commands,
  perform,
  reason,
  rejectOpen,
  run,
  scroll,
  selectedTask,
  setFilePreview,
  setLinkedAttemptId,
  setReason,
  setRejectOpen,
  setSelectedStageId,
  stage,
  theme,
}: Pick<
  WorkflowRunDetailController,
  | "busy"
  | "commands"
  | "perform"
  | "reason"
  | "rejectOpen"
  | "scroll"
  | "selectedTask"
  | "setFilePreview"
  | "setLinkedAttemptId"
  | "setReason"
  | "setRejectOpen"
  | "setSelectedStageId"
  | "theme"
> & { run: WorkflowLightRun } & { stage: WorkflowLightRun["stages"][number] }) {
  return !selectedTask &&
    ["waiting_review", "paused"].includes(run.state) &&
    stage.state === "waiting_review" &&
    stage.attempt?.resultDigest ? (
    <View style={{ gap: 8, paddingVertical: 6 }}>
      <Text style={styles.heading}>{botText("验收操作", "Review actions")}</Text>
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
              backgroundColor: pressed ? theme.backgroundSelected : theme.background,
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
                await commands.decideWorkflowRun({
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
            placeholder={botText("填写驳回意见（必填）", "Enter reason (required)")}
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
                await commands.decideWorkflowRun({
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
              await commands.controlWorkflowRun("return-collaboration");
              setRejectOpen(false);
              scroll.current?.scrollTo({ y: 0, animated: false });
            })
          }
        />
      ) : null}
    </View>
  ) : null;
}
