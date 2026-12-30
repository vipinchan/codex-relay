import type { MessageFileRequest } from "codex-relay/api-schema";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, View } from "react-native";
import { Text } from "@/components/ui/text";
import { botText } from "@/components/bots/bot-ui";
import { useTheme } from "@/hooks/use-theme";
import {
  downloadMessageFile,
  getMessageFileState,
  messageFileKey,
  subscribeMessageFiles,
} from "@/lib/message-file-downloads.web";

export function WorkflowArtifactBinary({
  request,
  kind,
}: {
  request: MessageFileRequest;
  kind: "image" | "pdf";
}) {
  const theme = useTheme(),
    key = messageFileKey(request);
  const state = useSyncExternalStore(subscribeMessageFiles, () => getMessageFileState(key));
  const [uri, setUri] = useState<string>();
  useEffect(() => {
    if (!getMessageFileState(key)) void downloadMessageFile(request);
  }, [key]);
  useEffect(() => {
    if (state?.status !== "ready") {
      setUri(undefined);
      return;
    }
    const ext = request.path.split(".").at(-1)?.toLowerCase();
    const type = kind === "pdf" ? "application/pdf" : "image/" + (ext === "jpg" ? "jpeg" : ext);
    const url = URL.createObjectURL(state.blob.slice(0, state.blob.size, type));
    setUri(url);
    return () => URL.revokeObjectURL(url);
  }, [state, kind, request.path]);
  if (uri && kind === "image")
    return (
      <img
        src={uri}
        alt={request.path}
        style={{ width: "100%", maxHeight: 520, objectFit: "contain" }}
      />
    );
  if (uri && kind === "pdf")
    return (
      <iframe
        src={uri}
        title={request.path}
        style={{ width: "100%", height: 600, border: "none" }}
      />
    );
  if (state?.status === "error" || !state)
    return (
      <Text style={{ color: theme.textSecondary }}>
        {botText("请使用下方文件操作加载或重试。", "Use the file actions below to load or retry.")}
      </Text>
    );
  return (
    <View style={{ alignItems: "center", padding: 28, gap: 8 }}>
      <ActivityIndicator color={theme.accent} />
      <Text>{botText("正在安全加载成果快照…", "Loading verified artifact…")}</Text>
    </View>
  );
}
