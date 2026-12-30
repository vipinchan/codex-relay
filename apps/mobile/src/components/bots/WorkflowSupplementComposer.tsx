import { isChineseAppLocale } from "@/lib/app-locale";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Text } from "@/components/ui/text";
import { createUuidV4, getCodexRelayPairingIdentity } from "@/lib/codex-relay-api";
import { ChatComposer } from "@/components/chat/ChatComposer";
import { getComposerDraft, setComposerDraft } from "@/state/chat-store";
import { LockedBotSessionControls, type FrozenRole } from "./BotSessionControls";
import { useQuery } from "@tanstack/react-query";
import { serverStateKeys, serverStateQueryFns } from "@/lib/server-state";
import { botComposerKey } from "./bot-direct-compose";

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
  botName,
  frozenRole,
  attemptId,
  turnId,
  send,
  onSent,
}: {
  conversationId: string;
  botName?: string;
  frozenRole?: FrozenRole;
  attemptId: string;
  turnId: string | null | undefined;
  send: (attemptId: string, input: Instruction) => Promise<Outcome>;
  onSent: () => Promise<void>;
}) {
  const modelsQuery = useQuery({queryKey: serverStateKeys.models(), queryFn: serverStateQueryFns.models, enabled: !!turnId});
  const busy = useRef(false);
  const composerId = botComposerKey(getCodexRelayPairingIdentity(), JSON.stringify([conversationId,attemptId,"supplement"]));
  const [pending, setPending] = useState<Instruction>();
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  async function submit() {
    const text = getComposerDraft(composerId).trim();
    if (busy.current || (!pending && (!turnId || !text))) return;
    if (!pending && text.length > 10000) {
      setNotice(tr("补充指令最多 10000 字符。","Supplemental instruction is limited to 10000 characters."));
      return;
    }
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
        if (getComposerDraft(composerId).trim() === instruction.text) setComposerDraft("",composerId);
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
      <ChatComposer
        composerThreadId={composerId}
        collaborationMode="default"
        placeholder={botName ? tr(`补充指令给 ${botName}`,`Add instruction to ${botName}`) : tr("补充要求或上下文","Add requirements or context")}
        footer={<LockedBotSessionControls role={frozenRole} models={modelsQuery.data?.models ?? []} />}
        enableFileMentions={false}
        attachmentsEnabled={false}
        disabled={!!pending || sending || !turnId}
        inputEditable={!!turnId && !pending && !sending}
        isAttachingImage={false}
        isRunning={false}
        onAttachImage={() => {}}
        onCancel={() => {}}
        onSend={() => void submit()}
        queuedPrompts={[]}
        rateLimitBuckets={[]}
        skills={[]}
        skillsLoadState="idle"
      />
      {pending ? <Pressable accessibilityRole="button" disabled={sending} onPress={() => void submit()} style={styles.action}>
        <Text style={styles.button}>{sending ? tr("发送中…","Sending…") : tr("核对／重试原请求","Check / retry same request")}</Text>
      </Pressable> : null}
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
    </View>
  );
}
const styles = StyleSheet.create((theme) => ({
  panel: { gap: 3 },
  label: { color: theme.textSecondary, fontSize: 11, paddingHorizontal: 18, paddingTop: 5 },
  action: { alignSelf: "flex-end", padding: 8 },
  button: { color: theme.accent, fontWeight: "600", fontSize: 14 },
  notice: { color: theme.textSecondary, fontSize: 12 },
}));
