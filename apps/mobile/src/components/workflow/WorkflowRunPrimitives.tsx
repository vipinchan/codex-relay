import { botText } from "@/components/bots/bot-ui";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/use-theme";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

export const stageLabels: Record<string, [string, string]> = {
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

export function stageHasAcceptanceDetails(stage: WorkflowLightRun["stages"][number]) {
  return !!(
    stage.reviewer?.criteria ||
    stage.validatorId ||
    stage.attempt?.machineEvidence ||
    stage.attempt?.review ||
    stage.attempt?.decision
  );
}

export function StageActionRow({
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

export function workflowFailureMessage(reason: string, state: string) {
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

export function WorkflowTechnicalDetails({ children }: { children: ReactNode }) {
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

export function WorkflowDisclosure({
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

export const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 38, gap: 12 },
  heading: { fontSize: 16, fontWeight: "600" },
  stageSection: { gap: 8, paddingVertical: 4 },
  card: { padding: 14, borderRadius: 14, gap: 10 },
  result: { gap: 8 },
  input: { padding: 10, borderRadius: 10, minHeight: 44 },
});
