import { ActivityIndicator, Pressable, View } from "react-native";
import { botText } from "@/components/bots/bot-ui";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/use-theme";

export function WorkflowAvailabilityState({
  state,
  onRetry,
  onReturn,
}: {
  state: "loading" | "unpaired" | "unreachable" | "incompatible";
  onRetry: () => void;
  onReturn: () => void;
}) {
  const theme = useTheme();
  const copy = {
    loading: [botText("正在检查服务端版本", "Checking Relay version"), ""],
    unpaired: [
      botText("尚未连接电脑", "No computer connected"),
      botText("连接 Relay 后即可使用工作流。", "Connect to a Relay computer to use Workflow."),
    ],
    unreachable: [
      botText("暂时无法连接工作流", "Could not connect to Workflow"),
      botText("请检查电脑连接后重新检查。", "Check the computer connection and try again."),
    ],
    incompatible: [
      botText("当前版本不支持工作流", "Workflow unavailable"),
      botText(
        "升级所连接电脑的 Relay 服务端后即可使用工作流，普通会话不受影响。",
        "Update Relay on the connected computer to use Workflow. Ordinary conversations remain available.",
      ),
    ],
  }[state];
  return (
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 24 }}>
      <View style={{ width: "100%", maxWidth: 420, alignItems: "center", gap: 12, padding: 24 }}>
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: 16,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.backgroundElement,
          }}
        >
          {state === "loading" ? (
            <ActivityIndicator color={theme.accent} />
          ) : (
            <Icon name="workflow" size={28} tintColor={theme.textSecondary} />
          )}
        </View>
        <Text style={{ fontSize: 19, fontWeight: "600", color: theme.text, textAlign: "center" }}>
          {copy[0]}
        </Text>
        {copy[1] ? (
          <Text style={{ color: theme.textSecondary, textAlign: "center", lineHeight: 22 }}>
            {copy[1]}
          </Text>
        ) : null}
        {state !== "loading" ? (
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 10,
              marginTop: 6,
            }}
          >
            {state !== "unpaired" ? (
              <Pressable
                accessibilityRole="button"
                onPress={onRetry}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 8,
                  backgroundColor: theme.accent,
                }}
              >
                <Text style={{ color: theme.onAccent, fontWeight: "600" }}>
                  {botText("重新检查", "Check again")}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={onReturn}
              style={{
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: theme.borderSubtle,
              }}
            >
              <Text style={{ color: theme.text, fontWeight: "600" }}>
                {botText("返回会话", "Return to conversations")}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}
