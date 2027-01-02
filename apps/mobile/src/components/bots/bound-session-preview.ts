import type { WorkspacePreviewTab } from "@/state/workspace-preview-store";

type Conversation = { id: string; kind: string; workspacePath?: string };
type Binding = {
  conversationId: string;
  kind: string;
  botId: string;
  threadId?: string | null;
  workspacePath?: string | null;
};

/** Never fall back from a specific member session to the Group's root. */
export function resolveBoundWorkspace(
  conversation: Conversation | undefined,
  bindings: readonly Binding[],
  memberBotId?: string,
  memberThreadId?: string,
): string | undefined {
  if (!conversation) return undefined;
  if (conversation.kind !== "group") return conversation.workspacePath || undefined;
  if (!memberBotId || !memberThreadId) return undefined;
  return (
    bindings.find(
      (b) =>
        b.kind === "group" &&
        b.conversationId === conversation.id &&
        b.botId === memberBotId &&
        b.threadId === memberThreadId,
    )?.workspacePath || undefined
  );
}

/** HTML can be opened by the shared Files viewer; no new SSH/serve actions. */
export function readOnlyPreviewTabs(tabs: readonly WorkspacePreviewTab[]): WorkspacePreviewTab[] {
  return tabs.filter((tab) => tab === "git" || tab === "files" || tab === "markdown");
}
