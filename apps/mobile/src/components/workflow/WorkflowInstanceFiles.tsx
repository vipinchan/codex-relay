import { WorkflowStoragePanel } from "./WorkflowStoragePanel";
import { BotRow, botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { type WorkflowLightRun } from "codex-relay/api-schema";
import { View } from "react-native";
import { ArtifactPreview, WorkflowInputMaterialRows } from "./WorkflowRunArtifacts";
import { stageLabels, styles } from "./WorkflowRunPrimitives";
import type { WorkflowRunDetailController } from "./useWorkflowRunDetailController";

export function WorkflowInstanceFiles({
  artifactsOpen,
  id,
  instanceOpen,
  instanceTab,
  router,
  run,
  theme,
}: Pick<
  WorkflowRunDetailController,
  "artifactsOpen" | "id" | "instanceOpen" | "instanceTab" | "router" | "theme"
> & { run: WorkflowLightRun }) {
  return instanceOpen && instanceTab === "files" ? (
    <>
      <WorkflowStoragePanel run={run} />
      {!!run.materialRefs?.length && (
        <>
          <Text style={styles.heading}>
            {botText("输入材料", "Input materials")} · {run.materialRefs.length}
          </Text>
          <WorkflowInputMaterialRows run={run} />
        </>
      )}
      <Text style={styles.heading}>{botText("节点产物", "Stage deliverables")}</Text>
      {artifactsOpen
        ? run.stages
            .filter(
              (s) =>
                !!s.attempt?.artifacts?.length ||
                !!(s.attempt?.threadId && s.conversationId) ||
                s.tasks?.some(
                  (t) =>
                    !!t.attempt?.artifacts?.length || !!(t.attempt?.threadId && t.conversationId),
                ),
            )
            .map((s) => (
              <View key={s.id} style={styles.result}>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "600",
                    color: theme.textSecondary,
                  }}
                >
                  {s.name} · {stageLabels[s.state] ? botText(...stageLabels[s.state]) : s.state}
                </Text>
                {s.attempt?.threadId && s.conversationId ? (
                  <BotRow
                    compact
                    title={botText("查看节点工作目录", "Browse stage workspace")}
                    onPress={() =>
                      router.push({
                        pathname: "/bot-chat/[conversationId]",
                        params: {
                          conversationId: s.conversationId!,
                          fromWorkflowRunId: id,
                          openPreview: "1",
                        },
                      })
                    }
                  />
                ) : null}
                {s.attempt?.artifacts?.map((artifact, index) => (
                  <ArtifactPreview
                    key={artifact.path}
                    attemptId={s.attempt!.id}
                    attempt={s.attempt!}
                    stage={s.name}
                    index={index}
                    path={artifact.path}
                    size={artifact.size}
                  />
                ))}
                {s.tasks?.map((task) => (
                  <View key={task.id}>
                    {task.attempt?.threadId && task.conversationId ? (
                      <BotRow
                        compact
                        title={
                          botText("查看任务工作目录", "Browse task workspace") + " · " + task.name
                        }
                        onPress={() =>
                          router.push({
                            pathname: "/bot-chat/[conversationId]",
                            params: {
                              conversationId: task.conversationId!,
                              fromWorkflowRunId: id,
                              openPreview: "1",
                            },
                          })
                        }
                      />
                    ) : null}
                    {task.attempt?.artifacts?.map((artifact, index) => (
                      <ArtifactPreview
                        key={task.id + artifact.path}
                        label={task.key + " · " + artifact.path}
                        attemptId={task.attempt!.id}
                        attempt={task.attempt!}
                        stage={s.name}
                        index={index}
                        path={artifact.path}
                        size={artifact.size}
                      />
                    ))}
                  </View>
                ))}
              </View>
            ))
        : null}
      {artifactsOpen &&
      !run.stages.some(
        (s) =>
          !!s.attempt?.artifacts?.length ||
          !!(s.attempt?.threadId && s.conversationId) ||
          s.tasks?.some(
            (t) => !!t.attempt?.artifacts?.length || !!(t.attempt?.threadId && t.conversationId),
          ),
      ) ? (
        <Text style={{ fontSize: 13, color: theme.textSecondary, paddingVertical: 6 }}>
          {botText("暂无节点产物或工作目录", "No stage deliverables or workspaces yet")}
        </Text>
      ) : null}
    </>
  ) : null;
}
