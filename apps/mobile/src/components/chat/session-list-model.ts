import type { BotSessionBinding, ThreadSummary } from "codex-relay/api-schema";
export type SessionOriginFilter = "all" | "free" | "bot" | "workflow";
export type SessionListItem = ThreadSummary & { binding?: BotSessionBinding };
export function mergeSessionList(
  free: ThreadSummary[],
  bindings: BotSessionBinding[],
): SessionListItem[] {
  const rows = new Map<string, SessionListItem>();
  for (const item of free) rows.set(item.id, item);
  for (const b of bindings) {
    // A pending BOT conversation is accessible through BOT/Run history, not a real Codex Session.
    if (!b.threadId) continue;
    const id = b.threadId;
    const native = rows.get(id);
    rows.set(id, {
      ...native,
      id,
      title:
        native?.title ||
        (b.kind === "group" ? b.botName : (b.taskName ?? b.stageName ?? b.botName)),
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
      state: b.state,
      cwd: b.workspacePath,
      messageCount: native?.messageCount ?? 0,
      lastMessagePreview: b.preview ?? native?.lastMessagePreview,
      binding: b,
    });
  }
  return [...rows.values()].sort(
    (a, b) =>
      Date.parse(b.lastActivityAt ?? b.updatedAt) - Date.parse(a.lastActivityAt ?? a.updatedAt),
  );
}
export function filterSessionList(
  rows: SessionListItem[],
  filter: SessionOriginFilter,
  search: string,
  association: { botId?: string; workflowId?: string } = {},
) {
  const term = search.trim().toLocaleLowerCase();
  return rows.filter(
    (r) =>
      (filter === "all" || filter === (r.binding?.origin ?? "free")) &&
      (!association.botId || r.binding?.botId === association.botId) &&
      (!association.workflowId ||
        (r.binding?.origin === "workflow" && r.binding.ownerId === association.workflowId)) &&
      (!term ||
        [
          r.title,
          r.lastMessagePreview,
          r.lastPrompt,
          r.cwd,
          r.binding?.projectPath,
          r.binding?.ownerName,
          r.binding?.botName,
          r.binding?.stageName,
          r.binding?.taskKey,
          r.binding?.taskName,
        ]
          .filter(Boolean)
          .some((v) => v!.toLocaleLowerCase().includes(term))),
  );
}

export function sessionAssociationOptions(rows: SessionListItem[], kind: "bot" | "workflow") {
  const options = new Map<string, string>();
  for (const row of rows) {
    const b = row.binding;
    if (!b) continue;
    if (kind === "bot") options.set(b.botId, b.botName);
    else if (b.origin === "workflow" && b.ownerId) options.set(b.ownerId, b.ownerName ?? b.ownerId);
  }
  const names = new Map<string, number>();
  for (const label of options.values()) names.set(label, (names.get(label) ?? 0) + 1);
  return [...options]
    .map(([id, label]) => ({
      id,
      label: (names.get(label) ?? 0) > 1 ? label + " · " + id.slice(-6) : label,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function sessionBindingLabel(binding: BotSessionBinding | undefined) {
  if (!binding) return undefined;
  if (binding.origin === "bot") return ["BOT", binding.botName].filter(Boolean).join(" · ");
  return [
    binding.kind === "group" ? "Group" : "Pipeline",
    binding.ownerName,
    binding.stageName,
    binding.taskKey,
    binding.botName,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function sessionGateLabel(
  binding: BotSessionBinding | undefined,
  zh: boolean,
): { text: string; tone: "success" | "danger" | "neutral" } | undefined {
  switch (binding?.gateDecision) {
    case "approved":
      return { text: zh ? "已通过" : "Accepted", tone: "success" };
    case "rejected":
      return { text: zh ? "已驳回" : "Rejected", tone: "danger" };
    case "review_passed":
      return { text: zh ? "评审通过" : "Review passed", tone: "success" };
    case "review_failed":
      return { text: zh ? "评审失败" : "Review failed", tone: "danger" };
    case "superseded":
      return { text: zh ? "已失效" : "Superseded", tone: "neutral" };
    default:
      return undefined;
  }
}

export function sessionProjectPath(row: SessionListItem): string | undefined {
  if (row.binding?.origin === "workflow") return row.binding.projectPath ?? undefined;
  return row.binding?.projectPath ?? row.cwd ?? undefined;
}
