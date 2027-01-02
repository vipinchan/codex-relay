import { useQuery } from "@tanstack/react-query";
import { WorkspacePreviewSurface } from "@/components/chat/WorkspacePreviewSurface";
import { useComputerOperations } from "@/hooks/use-computer-operations";
import { getWorkspaceChanges, getCodexRelayCacheIdentity } from "@/lib/codex-relay-api";
import type { WorkspaceMarkdownPreviewTarget } from "@/components/chat/workspace-preview/markdown-target";

const unavailable = () => {
  throw new Error("Bound session workspace preview is read-only.");
};

export function BoundWorkspacePreview({
  workspacePath,
  running,
  markdownTarget,
  onClose,
}: {
  workspacePath: string;
  running: boolean;
  markdownTarget?: WorkspaceMarkdownPreviewTarget;
  onClose: () => void;
}) {
  const serverUrl = getCodexRelayCacheIdentity();
  const ops = useComputerOperations({ getWorkspaceChanges });
  const changes = useQuery({
    queryKey: ["bound-workspace-changes", serverUrl, workspacePath],
    queryFn: () => ops.getWorkspaceChanges({ workspacePath, rootOnly: true }),
    enabled: !!workspacePath,
    staleTime: 15000,
  });
  return (
    <WorkspacePreviewSurface
      key={serverUrl + ":" + workspacePath}
      isFocused
      isRunning={running}
      isLoadingChanges={changes.isFetching}
      serverUrl={serverUrl}
      workspacePath={workspacePath}
      workspaceChanges={changes.data?.workspacePath === workspacePath ? changes.data : undefined}
      workspaceChangesError={changes.error instanceof Error ? changes.error.message : undefined}
      markdownPreviewTarget={markdownTarget}
      readOnly
      embedded
      onClose={onClose}
      onCheckoutBranch={unavailable}
      onCommitPush={unavailable}
      onCreatePullRequest={unavailable}
      onRefreshChanges={async () => {
        await changes.refetch();
      }}
    />
  );
}
