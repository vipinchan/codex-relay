import type { MessageFileRequest } from "codex-relay/api-schema";
import { Image } from "expo-image";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Platform, View } from "react-native";
import { WorkflowPdfPreviewView } from "./WorkflowPdfPreviewView";
import { Text } from "@/components/ui/text";
import { botText } from "@/components/bots/bot-ui";
import { useTheme } from "@/hooks/use-theme";
import {
  downloadMessageFile,
  getMessageFileState,
  messageFileKey,
  subscribeMessageFiles,
} from "@/lib/message-file-downloads";

export function WorkflowArtifactBinary({
  request,
  kind,
}: {
  request: MessageFileRequest;
  kind: "image" | "pdf";
}) {
  const theme = useTheme();
  const key = messageFileKey(request);
  const state = useSyncExternalStore(subscribeMessageFiles, () => getMessageFileState(key));
  const supported = kind === "image" || Platform.OS === "ios" || Platform.OS === "android";
  const [pdfError, setPdfError] = useState(false);
  const [pageCount, setPageCount] = useState<number>();
  useEffect(() => {
    setPdfError(false);
    setPageCount(undefined);
  }, [key]);
  useEffect(() => {
    if (supported && !getMessageFileState(key)) void downloadMessageFile(request);
  }, [key, supported]);
  if (!supported) {
    return (
      <Text style={{ color: theme.textSecondary }}>
        {botText(
          "此设备暂不支持内嵌 PDF，请使用下方文件操作打开。",
          "Embedded PDF is unavailable on this device. Open it using the file actions below.",
        )}
      </Text>
    );
  }
  if (state?.status === "ready") {
    const uri = state.file.uri;
    if (kind === "image")
      return (
        <Image
          source={{ uri }}
          contentFit="contain"
          accessibilityLabel={request.path}
          style={{ width: "100%", height: 360, backgroundColor: theme.backgroundElement }}
        />
      );
    if (state.size > 32 * 1024 * 1024 || pdfError)
      return (
        <Text style={{ color: theme.textSecondary }}>
          {botText(
            "此 PDF 无法内嵌预览，请使用下方已校验文件的系统打开或保存。",
            "Inline PDF unavailable. Open or save the verified file using the actions below.",
          )}
        </Text>
      );
    return (
      <View style={{ gap: 6 }}>
        {pageCount !== undefined ? (
          <Text style={{ fontSize: 12, color: theme.textSecondary }}>
            {botText("PDF 共", "PDF ·")} {pageCount} {botText("页", "pages")}
          </Text>
        ) : null}
        <View
          style={{
            height: 540,
            borderRadius: 10,
            overflow: "hidden",
            borderWidth: 1,
            borderColor: theme.borderSubtle,
          }}
        >
          <WorkflowPdfPreviewView
            key={uri}
            uri={uri}
            style={{ flex: 1 }}
            onLoad={(event) => setPageCount(event.nativeEvent.pageCount)}
            onError={() => setPdfError(true)}
          />
        </View>
      </View>
    );
  }
  if (state?.status === "error")
    return (
      <Text style={{ color: theme.textSecondary }}>
        {botText("预览加载失败，请在下方重试。", "Preview failed. Retry below.")}
      </Text>
    );
  if (!state)
    return (
      <Text style={{ color: theme.textSecondary }}>
        {botText("点击下方下载以加载预览。", "Tap Download below to load the preview.")}
      </Text>
    );
  return (
    <View style={{ alignItems: "center", padding: 28, gap: 8 }}>
      <ActivityIndicator color={theme.accent} />
      <Text style={{ color: theme.textSecondary }}>
        {botText("正在安全加载成果快照…", "Loading verified artifact…")}
      </Text>
    </View>
  );
}
