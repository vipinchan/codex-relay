import { useQuery } from "@tanstack/react-query";
import type { MessageFileRequest } from "codex-relay/api-schema";
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { BotPage, botError, botText } from "@/components/bots/bot-ui";
import { LocalFileCard } from "@/components/chat/MessageFileCards";
import { WorkspaceMarkdownPreview } from "@/components/chat/workspace-preview/WorkspaceMarkdownPreview";
import { Text } from "@/components/ui/text";
import { Icon } from "@/components/ui/icon";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import {
  getCodexRelayCacheIdentity,
  getWorkflowArtifactPreview,
  getWorkflowMaterialPreview,
} from "@/lib/codex-relay-api";
import { useState } from "react";
import { artifactViewKind, formatArtifactSize } from "./workflow-presentation";
import { WorkflowArtifactBinary } from "./WorkflowArtifactBinary";

export function WorkflowArtifactScreen({
  attemptId,
  materialRunId,
  index,
  stage,
  version,
  status,
  embedded = false,
}: {
  attemptId: string;
  materialRunId?: string;
  index: number;
  stage?: string;
  version?: string;
  status?: string;
  embedded?: boolean;
}) {
  const theme = useTheme();
  const ops = useComputerOperations({ getWorkflowArtifactPreview, getWorkflowMaterialPreview });
  const q = useQuery({
    queryKey: [
      "workflow-artifact",
      getCodexRelayCacheIdentity(),
      materialRunId ? "material" : "artifact",
      materialRunId ?? attemptId,
      index,
    ],
    queryFn: () =>
      materialRunId
        ? ops.getWorkflowMaterialPreview(materialRunId, index)
        : ops.getWorkflowArtifactPreview(attemptId, index),
    enabled: !!(materialRunId ?? attemptId) && Number.isInteger(index) && index >= 0,
  });
  const [showTechnical, setShowTechnical] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const artifact = q.data?.artifact;
  const name = artifact?.path.split("/").at(-1) ?? botText("成果预览", "Artifact preview");
  const kind = artifact ? artifactViewKind(artifact.path) : "unsupported";
  const request: MessageFileRequest | undefined = artifact
    ? {
        source: materialRunId ? "material" : "artifact",
        conversationId: materialRunId ?? attemptId,
        messageId: String(index),
        path: artifact.path,
      }
    : undefined;
  const previewContent =
    artifact && request && q.data ? (
      kind === "markdown" && q.data.preview !== null ? (
        <WorkspaceMarkdownPreview markdown={q.data.preview} />
      ) : (kind === "text" || kind === "unsupported") && q.data.preview !== null ? (
        <Text selectable style={{ fontFamily: Fonts.mono, fontSize: 13, lineHeight: 20 }}>
          {q.data.preview || botText("空文件", "Empty file")}
        </Text>
      ) : kind === "image" || kind === "pdf" ? (
        <WorkflowArtifactBinary request={request} kind={kind} />
      ) : (
        <View
          style={{
            padding: 16,
            borderRadius: 10,
            backgroundColor: theme.backgroundElement,
            gap: 5,
          }}
        >
          <Text style={{ fontWeight: "600" }}>
            {botText("此文件暂不支持内嵌预览", "Inline preview unavailable")}
          </Text>
          <Text style={{ fontSize: 13, color: theme.textSecondary }}>
            {botText(
              "文件格式或大小超出在线预览范围。可安全下载原始快照，通过系统打开。",
              "The format or size is outside the inline preview range. Download the original snapshot to open it with your system.",
            )}
          </Text>
        </View>
      )
    ) : null;
  const content = (
    <View style={{ gap: 14, minWidth: 0 }}>
      {q.isLoading ? <ActivityIndicator color={theme.accent} /> : null}
      {q.error ? (
        <Pressable onPress={() => void q.refetch()}>
          <Text style={{ color: theme.danger }}>
            {botError(q.error)} · {botText("重试", "Retry")}
          </Text>
        </Pressable>
      ) : null}
      {artifact && request && q.data ? (
        <>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingBottom: 12,
              borderBottomWidth: 1,
              borderBottomColor: theme.borderSubtle,
            }}
          >
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                backgroundColor: theme.backgroundElement,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="file" size={21} tintColor={theme.accent} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ fontWeight: "600" }}>{artifact.path}</Text>
              <Text style={{ fontSize: 12, color: theme.textSecondary }}>
                {[
                  stage,
                  version,
                  status,
                  formatArtifactSize(artifact.size),
                  materialRunId
                    ? botText("已绑定输入 · 只读", "Registered input · read-only")
                    : botText("只读快照", "Read-only snapshot"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
          </View>
          <LocalFileCard
            request={request}
            file={{ name, extension: name.split(".").at(-1)?.toUpperCase() }}
            onPreview={() => setPreviewOpen(true)}
          />
          {!previewOpen ? (
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 12, color: theme.textSecondary }}>
                {botText("文件预览", "File preview")}
              </Text>
              {previewContent}
            </View>
          ) : null}
          {previewOpen ? (
            <Modal visible animationType="slide" onRequestClose={() => setPreviewOpen(false)}>
              <SafeAreaProvider>
                <BotPage
                  title={name}
                  backLabel={botText("关闭", "Close")}
                  onBack={() => setPreviewOpen(false)}
                >
                  <ScrollView contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: 32 }}>
                    {previewContent}
                  </ScrollView>
                </BotPage>
              </SafeAreaProvider>
            </Modal>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showTechnical }}
            onPress={() => setShowTechnical(!showTechnical)}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8 }}
          >
            <Icon
              name={showTechnical ? "expand" : "chevronRight"}
              size={16}
              tintColor={theme.textSecondary}
            />
            <Text style={{ fontSize: 12, color: theme.textSecondary }}>
              {botText("技术详情", "Technical details")}
            </Text>
          </Pressable>
          {showTechnical ? (
            <Text selectable style={{ fontSize: 12, color: theme.textSecondary }}>
              SHA256 {artifact.sha256}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
  if (embedded) return content;
  return (
    <BotPage title={name}>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: 32 }}>
        {content}
      </ScrollView>
    </BotPage>
  );
}
