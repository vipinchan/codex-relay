import { statfs } from "node:fs/promises";

/** Filesystem capacity is advisory; writes may still race other users/processes. */
export async function workflowAvailableBytes(path: string): Promise<number | null> {
  try {
    const fs = await statfs(path, { bigint: true });
    const bytes = fs.bavail * fs.bsize;
    if (bytes < 0n) return null;
    return Number(
      bytes > BigInt(Number.MAX_SAFE_INTEGER) ? BigInt(Number.MAX_SAFE_INTEGER) : bytes,
    );
  } catch {
    return null;
  }
}

/** No deletion or broad filesystem scan. Existing atomic capture cleanup handles races. */
export async function requireWorkflowCapacity(path: string, requestedBytes: number) {
  const available = await workflowAvailableBytes(path);
  if (available !== null && requestedBytes > available)
    throw Error("Insufficient workspace disk space for Workflow artifact capture.");
}
