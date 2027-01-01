import { BotRow, botText } from "@/components/bots/bot-ui";
import { useDesktopPaneRouter } from "@/components/chat/desktop-pane-router";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/use-theme";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { type Href } from "expo-router";
import { createContext, useContext } from "react";
import { Pressable, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { artifactViewKind, formatArtifactSize } from "./workflow-presentation";
import { WorkflowDisclosure, WorkflowTechnicalDetails } from "./WorkflowRunPrimitives";

export type RunFilePreview = {
  attemptId: string;
  materialRunId?: string;
  index: number;
  stage?: string;
  version?: string;
  status?: string;
};

export const RunFilePreviewContext = createContext<((preview: RunFilePreview) => void) | undefined>(
  undefined,
);

export function StageInputFiles({
  run,
  stage,
  open,
  onPress,
}: {
  run: WorkflowLightRun;
  stage: WorkflowLightRun["stages"][number];
  open: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const indexes = [...new Set((stage.inputRefs ?? []).map((r) => r.sourceStageIndex))];
  const groups = indexes.map((index) => {
    const source = run.stages[index];
    const refs = (stage.inputRefs ?? []).filter((r) => r.sourceStageIndex === index);
    const accepted = source?.state === "accepted" ? source.attempt : undefined;
    const files = (accepted?.artifacts ?? []).flatMap((file, i) =>
      refs.some((r) => !r.path || r.path === file.path) ? [{ file, i }] : [],
    );
    return { index, source, accepted, files, refs };
  });
  const count = groups.reduce((n, g) => n + g.files.length, 0);
  return (
    <View style={{ gap: 6 }}>
      <WorkflowDisclosure
        title={
          botText("阶段输入", "Stage inputs") + " · " + count + " " + botText("个文件", "files")
        }
        open={open}
        onPress={onPress}
      />
      {open
        ? groups.map(({ index, source, accepted, files, refs }) => (
            <View key={index} style={{ gap: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: theme.textSecondary }}>
                {source?.name ?? botText("上游阶段", "Upstream stage")}
              </Text>
              {files.map(({ file, i }) => (
                <ArtifactPreview
                  key={file.path}
                  attemptId={accepted!.id}
                  attempt={accepted!}
                  stage={source?.name}
                  index={i}
                  path={file.path}
                  size={file.size}
                />
              ))}
              {refs
                .filter((r) => r.path && !files.some((f) => f.file.path === r.path))
                .map((r) => (
                  <Text key={r.path} style={{ fontSize: 12, color: theme.textSecondary }}>
                    {r.path} · {botText("未取得已验收文件", "Accepted file unavailable")}
                  </Text>
                ))}
              {refs.some((r) => !r.path) && accepted?.resultText && !accepted.artifacts?.length ? (
                <WorkflowTechnicalDetails>
                  <Text selectable>{accepted.resultText}</Text>
                </WorkflowTechnicalDetails>
              ) : null}
            </View>
          ))
        : null}
    </View>
  );
}

export function WorkflowInputMaterialRows({
  run,
}: {
  run: Pick<WorkflowLightRun, "id" | "materialRefs">;
}) {
  const router = useDesktopPaneRouter();
  const theme = useTheme();
  const openPreview = useContext(RunFilePreviewContext);
  return (
    <View style={{ gap: 4 }}>
      {run.materialRefs?.map((material, index) => (
        <BotRow
          key={material.path}
          compact
          title={material.path.split("/").at(-1) ?? material.path}
          subtitle={material.path + " · " + formatArtifactSize(material.size)}
          leading={<Icon name="file" size={19} tintColor={theme.textSecondary} />}
          onPress={() =>
            openPreview
              ? openPreview({
                  attemptId: "",
                  materialRunId: run.id,
                  index,
                  stage: botText("输入材料", "Input material"),
                })
              : router.push(
                  ("/workflow-artifact?" +
                    new URLSearchParams({
                      materialRunId: run.id,
                      index: String(index),
                      stage: botText("输入材料", "Input material"),
                    }).toString()) as Href,
                )
          }
        />
      ))}
    </View>
  );
}

export type ArtifactAttempt = NonNullable<WorkflowLightRun["stages"][number]["attempt"]>;

export function artifactStatus(a: Pick<ArtifactAttempt, "supersededAt" | "decision" | "phase">) {
  return a.supersededAt
    ? botText("已失效", "Superseded")
    : a.decision === "approve"
      ? botText("已通过", "Accepted")
      : a.decision === "reject"
        ? botText("已驳回", "Rejected")
        : a.phase === "terminal"
          ? botText("待验收", "Awaiting review")
          : botText("已登记", "Registered");
}

export function openWorkflowArtifact(
  router: ReturnType<typeof useDesktopPaneRouter>,
  attemptId: string,
  index: number,
  stage?: string,
  attempt?: Pick<ArtifactAttempt, "ordinal" | "supersededAt" | "decision" | "phase">,
) {
  const params = new URLSearchParams({ attemptId, index: String(index) });
  if (stage) params.set("stage", stage);
  if (attempt) {
    params.set("version", "v" + attempt.ordinal);
    params.set("status", artifactStatus(attempt));
  }
  router.push(("/workflow-artifact?" + params.toString()) as Href);
}

export function ArtifactPreview({
  attemptId,
  index,
  path,
  size,
  label,
  stage,
  attempt,
  onOpen,
  selected = false,
}: {
  attemptId: string;
  index: number;
  path: string;
  size: number;
  label?: string;
  stage?: string;
  attempt?: Pick<ArtifactAttempt, "ordinal" | "supersededAt" | "decision" | "phase">;
  onOpen?: () => void;
  selected?: boolean;
}) {
  const router = useDesktopPaneRouter();
  const theme = useTheme();
  const kind = artifactViewKind(path),
    name = label ?? path.split("/").at(-1) ?? path;
  const version = attempt ? "v" + attempt.ordinal : undefined;
  const status = attempt ? artifactStatus(attempt) : undefined;
  const subtitle = [
    path.includes("/") ? path : undefined,
    formatArtifactSize(size),
    version,
    status,
  ]
    .filter(Boolean)
    .join(" · ");
  const openPreview = useContext(RunFilePreviewContext);
  const open =
    onOpen ??
    (() =>
      openPreview
        ? openPreview({ attemptId, index, stage, version, status })
        : openWorkflowArtifact(router, attemptId, index, stage, attempt));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={botText("预览成果", "Preview artifact") + " " + path}
      onPress={open}
      accessibilityState={{ selected }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        minHeight: 54,
        paddingVertical: 8,
        paddingHorizontal: 4,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.borderSubtle,
        backgroundColor: pressed || selected ? theme.backgroundSelected : theme.background,
      })}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 8,
          backgroundColor: theme.backgroundElement,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon
          name={kind === "image" ? "attach" : "file"}
          size={19}
          tintColor={theme.textSecondary}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={2} style={{ fontWeight: "600", fontSize: 14 }}>
          {name}
        </Text>
        <Text numberOfLines={2} style={{ fontSize: 12, color: theme.textSecondary }}>
          {subtitle}
        </Text>
      </View>
      <Icon name="chevronRight" size={16} tintColor={theme.textSecondary} />
    </Pressable>
  );
}
