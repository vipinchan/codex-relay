// Bump only when free-session list semantics change, invalidating old client pages.
export const freeSessionListRevision = "native-free-session-v1";

// Codex persists the source when Relay creates BOT and internal title sessions.
// Workflow execution reuses BOT sessions, so the same origin covers both.
export function isFreeSession(
  thread: { id: string; threadSource?: string | null; parentThreadId?: string | null },
  ownedIds: ReadonlySet<string>,
  internalIds: ReadonlySet<string>,
) {
  return (
    !thread.parentThreadId &&
    thread.threadSource !== "codex-relay-bot" &&
    thread.threadSource !== "codex-relay-title" &&
    !ownedIds.has(thread.id) &&
    !internalIds.has(thread.id)
  );
}
