import type { DesktopPaneRoute } from "@/components/chat/desktop-pane-router";
import { DesktopDetailInsetProvider } from "@/components/chat/desktop-detail-insets";
import { BotChatScreen } from "@/components/bots/BotChatScreen";
import { BotPreviewScreen } from "@/components/bots/BotPreviewScreen";
import { WorkflowRunDetail } from "./WorkflowRunDetail";
import { WorkflowRunCreator } from "./WorkflowRunCreator";
import { WorkflowTemplateEditor } from "./WorkflowTemplateEditor";
import { WorkflowGroupCreator, WorkflowGroupTemplateEditor } from "./WorkflowGroups";
import { WorkflowArtifactScreen } from "./WorkflowArtifactScreen";

/** Render the same screens as the existing mobile routes, inside the desktop content pane. */
export function WorkflowPaneScreen({ route }: { route: DesktopPaneRoute }) {
  const p = route.params;
  let screen;
  switch (route.pathname) {
    case "/workflow-run/[id]":
      screen = (
        <WorkflowRunDetail
          id={p.id}
          focusedStageId={p.stageId}
          focusedTaskId={p.taskId}
          focusedAttemptId={p.attemptId}
          focusedReview={p.review === "1"}
        />
      );
      break;
    case "/workflow-run/new":
      screen = (
        <WorkflowRunCreator
          sourceRunId={p.sourceRunId}
          templateId={p.templateId}
          templateVersion={p.templateVersion ? Number(p.templateVersion) : undefined}
        />
      );
      break;
    case "/workflow-template/[id]":
      screen = <WorkflowTemplateEditor id={p.id} />;
      break;
    case "/workflow-template/new":
      screen = <WorkflowTemplateEditor importOpen={p.mode === "import"} />;
      break;
    case "/workflow-group/new":
      screen = <WorkflowGroupCreator templateId={p.templateId} />;
      break;
    case "/workflow-group/template":
      screen = <WorkflowGroupTemplateEditor id={p.id} />;
      break;
    case "/bot-chat/[conversationId]":
      screen = (
        <BotChatScreen
          embedded
          conversationId={p.conversationId}
          messageId={p.messageId}
          memberBotId={p.memberBotId}
          memberThreadId={p.memberThreadId}
          fromGroup={p.fromGroup === "1"}
          fromWorkflowRunId={p.fromWorkflowRunId}
          initialPreview={p.openPreview === "1"}
        />
      );
      break;
    case "/bot-preview/[conversationId]":
      screen = (
        <BotPreviewScreen
          conversationId={p.conversationId}
          filePath={p.filePath}
          memberBotId={p.memberBotId}
          memberThreadId={p.memberThreadId}
        />
      );
      break;
    case "/workflow-artifact":
      screen = (
        <WorkflowArtifactScreen
          attemptId={p.attemptId ?? ""}
          materialRunId={p.materialRunId}
          index={Number(p.index ?? -1)}
          stage={p.stage}
          version={p.version}
          status={p.status}
        />
      );
      break;
    default:
      return null;
  }
  return <DesktopDetailInsetProvider>{screen}</DesktopDetailInsetProvider>;
}
