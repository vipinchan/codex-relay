import { isChineseAppLocale } from "@/lib/app-locale";
import { useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Text } from "@/components/ui/text";
import { createUuidV4 } from "@/lib/codex-relay-api";

type Instruction = {
  conversationId: string;
  expectedTurnId: string;
  requestId: string;
  text: string;
};
type Outcome = { status: "accepted" | "pending" | "unknown" };
const zh = isChineseAppLocale;
const tr = (cn: string, en: string) => (zh ? cn : en);
export function WorkflowSupplementComposer({
  conversationId,
  attemptId,
  turnId,
  send,
  onSent,
}: {
  conversationId: string;
  attemptId: string;
  turnId: string | null | undefined;
  send: (attemptId: string, input: Instruction) => Promise<Outcome>;
  onSent: () => Promise<void>;
}) {
  const busy = useRef(false);
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Instruction>();
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  async function submit() {
    if (busy.current || (!pending && (!turnId || !text.trim()))) return;
    const instruction = pending ?? {
      conversationId,
      expectedTurnId: turnId!,
      requestId: createUuidV4(),
      text: text.trim(),
    };
    busy.current = true;
    setSending(true);
    setPending(instruction);
    try {
      const result = await send(attemptId, instruction);
      if (result.status === "accepted") {
        setPending(undefined);
        setText("");
        setNotice(tr("已追加至当前执行。", "Added to the current execution."));
      } else {
        setNotice(
          tr(
            "发送状态未确认。仅可重试原请求，不会重复发送已登记指令。",
            "Delivery unconfirmed. Retry only the same request; registered instructions will not be sent twice.",
          ),
        );
      }
    } catch (error) {
      setNotice(
        tr("未确认发送结果：", "Delivery not confirmed: ") +
          (error instanceof Error ? error.message : String(error)),
      );
    } finally {
      busy.current = false;
      setSending(false);
      await onSent().catch(() => undefined);
    }
  }
  if (!turnId && !pending) return null;
  return (
    <View style={styles.panel}>
      <Text style={styles.label}>
        {tr("追加指令 · 仅当前执行", "Supplement · current execution only")}
      </Text>
      <TextInput
        accessibilityLabel={tr("追加指令", "Supplemental instruction")}
        value={text}
        onChangeText={setText}
        editable={!!turnId && !pending && !sending}
        multiline
        maxLength={10000}
        style={styles.input}
        placeholder={tr("补充要求或上下文", "Add requirements or context")}
      />
      <Pressable
        accessibilityRole="button"
        disabled={sending || (!pending && (!turnId || !text.trim()))}
        onPress={() => void submit()}
        style={styles.action}
      >
        <Text style={styles.button}>
          {sending
            ? tr("发送中…", "Sending…")
            : pending
              ? tr("核对／重试原请求", "Check / retry same request")
              : tr("追加至当前执行", "Send to current execution")}
        </Text>
      </Pressable>
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
    </View>
  );
}
const styles = StyleSheet.create((theme) => ({
  panel: { paddingHorizontal: 16, paddingVertical: 8, gap: 6 },
  label: { color: theme.textSecondary, fontSize: 12 },
  input: {
    borderColor: theme.backgroundElement,
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 44,
    maxHeight: 118,
    padding: 10,
    color: theme.text,
  },
  action: { alignSelf: "flex-end", padding: 8 },
  button: { color: theme.accent, fontWeight: "600", fontSize: 14 },
  notice: { color: theme.textSecondary, fontSize: 12 },
}));
