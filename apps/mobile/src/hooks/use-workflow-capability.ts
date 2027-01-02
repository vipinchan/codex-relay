import { useQuery } from "@tanstack/react-query";
import { getVersion, getCodexRelayCacheIdentity } from "@/lib/codex-relay-api";
import { useComputerOperations } from "@/hooks/use-computer-operations";

export function useWorkflowCapability(paired: boolean) {
  const ops = useComputerOperations({ getVersion });
  const version = useQuery({
    queryKey: ["workflow-protocol", getCodexRelayCacheIdentity()],
    queryFn: ops.getVersion,
    enabled: paired,
    retry: false,
    staleTime: 0,
  });
  const available = paired && !version.error && version.data?.workflowProtocol === 1;
  const incompatible = paired && !!version.data && !version.error && !available;
  return { version, available, incompatible };
}
