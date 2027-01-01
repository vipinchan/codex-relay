import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import type { WorkflowLightRun, WorkflowStorageSummary } from "codex-relay/api-schema";
import { Text } from "@/components/ui/text";
import { botText } from "@/components/bots/bot-ui";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { useTheme } from "@/hooks/use-theme";
import {
  CodexRelayApiError,
  getCodexRelayCacheIdentity,
  getWorkflowStorageSummary,
} from "@/lib/codex-relay-api";
import { formatArtifactSize } from "./workflow-presentation";
import { StageHistory } from "./WorkflowRunHistory";
import { WorkflowDisclosure } from "./WorkflowRunPrimitives";

function sizeLabel(size: number) {
  return size >= 1024 ** 3 ? (size / 1024 ** 3).toFixed(1) + " GB" : formatArtifactSize(size);
}
function stats(label: string, data: { files: number; indexedBytes: number }) {
  return label + " · " + data.files + " · " + sizeLabel(data.indexedBytes);
}

/** Details are read-only and fetched only while the instance files tab is visible. */
export function WorkflowStoragePanel({ run }: { run: WorkflowLightRun }) {
  const server = getCodexRelayCacheIdentity();
  const ops = useComputerOperations({ getWorkflowStorageSummary });
  const q = useQuery({
    queryKey: ["workflow-storage", server, run.id, run.revision],
    queryFn: () => ops.getWorkflowStorageSummary(run.id),
    retry: false,
  });
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // Existing servers without this additive route still support the original files UI.
  if (q.error) {
    if (q.error instanceof CodexRelayApiError && q.error.status === 404) return null;
    return (
      <Text style={{ color: theme.danger }} onPress={() => void q.refetch()}>
        {botText("成果存储统计失败，点击重试", "Storage statistics unavailable. Tap to retry.")}
      </Text>
    );
  }
  if (!q.data) return null;
  const data: WorkflowStorageSummary = q.data;
  const lowSpace = data.availableBytes !== null && data.availableBytes < data.captureMaxBytes;
  return (
    <View style={{ gap: 8 }}>
      <WorkflowDisclosure
        title={
          botText("成果存储", "Artifact storage") + " · " + sizeLabel(data.managed.indexedBytes)
        }
        open={open}
        onPress={() => setOpen(!open)}
      />
      {lowSpace ? (
        <Text style={{ color: theme.danger, fontSize: 12 }}>
          {botText(
            "工作区剩余空间低于单次成果上限",
            "Workspace free space is below the capture limit",
          )}
        </Text>
      ) : null}
      {open ? (
        <View style={{ gap: 5 }}>
          <Text>{stats(botText("成果快照", "Output snapshots"), data.outputs)}</Text>
          <Text>
            {stats(botText("历史独有快照", "Historical-only snapshots"), data.historicalOutputs)}
          </Text>
          <Text>
            {stats(
              botText("已验收快照（含历史）", "Accepted snapshots, including history"),
              data.acceptedOutputs,
            )}
          </Text>
          <Text>{stats(botText("补充材料", "Supplemental materials"), data.supplemental)}</Text>
          <Text>{stats(botText("原始材料引用", "Original material references"), data.inputs)}</Text>
          {data.availableBytes !== null ? (
            <Text>
              {botText("工作区可用空间", "Workspace free space")} · {sizeLabel(data.availableBytes)}
            </Text>
          ) : null}
          <Text style={{ fontSize: 12, color: theme.textSecondary }}>
            {botText("单次成果上限", "Per-capture limit")} {sizeLabel(data.captureMaxBytes)} /{" "}
            {data.captureMaxFiles} {botText("个文件", "files")}
            {" · "}
            {botText("人工上传上限", "Manual upload limit")} {sizeLabel(data.manualUploadMaxBytes)}
          </Text>
        </View>
      ) : null}
      {data.historicalVersions > 0 ? (
        <View style={{ gap: 6 }}>
          <WorkflowDisclosure
            title={
              botText("历史成果版本", "Historical artifact versions") +
              " · " +
              data.historicalVersions
            }
            open={historyOpen}
            onPress={() => setHistoryOpen(!historyOpen)}
          />
          {historyOpen
            ? run.stages
                .filter((s) =>
                  data.stageVersions.some((v) => v.stageId === s.id && v.historical > 0),
                )
                .map((s) => (
                  <View key={s.id} style={{ gap: 5 }}>
                    <Text style={{ fontWeight: "600" }}>{s.name}</Text>
                    <StageHistory
                      runId={run.id}
                      stageId={s.id}
                      revision={run.revision}
                      attemptIds={
                        data.stageVersions.find((v) => v.stageId === s.id)?.historicalAttemptIds
                      }
                    />
                  </View>
                ))
            : null}
        </View>
      ) : null}
    </View>
  );
}
