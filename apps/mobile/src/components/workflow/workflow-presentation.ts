import type { WorkflowRunEventSchema } from "codex-relay/api-schema";

type WorkflowRunEvent = ReturnType<typeof WorkflowRunEventSchema.parse>;
type Tone = "success" | "danger" | "active" | "neutral";
type Label = [string, string, Tone];
const events: Record<string, Label> = {
  created: ["创建实例", "Instance created", "neutral"],
  archived: ["归档实例", "Instance archived", "neutral"],
  restored: ["恢复实例", "Instance restored", "neutral"],
  metadata_updated: ["更新实例资料", "Instance details updated", "neutral"],
  revision_confirmed: ["确认规格修订", "Revision confirmed", "active"],
  script_approved: ["批准脚本运行", "Script execution approved", "active"],
  task_rework: ["任务返工", "Task revision requested", "active"],
  auto_rework: ["自动返工", "Automatic revision", "active"],
  supplement_reserved: ["登记追加指令", "Follow-up registered", "neutral"],
  supplement_accepted: ["已接收追加指令", "Follow-up accepted", "active"],
  supplement_unknown: ["追加指令待确认", "Follow-up unconfirmed", "danger"],
  collaboration_material: ["补充阶段资料", "Stage material added", "neutral"],
  collaboration_rework: ["协作阶段返工", "Collaborative revision", "active"],
};
const states: Record<string, Label> = {
  draft: ["实例草稿", "Workflow draft", "neutral"],
  running: ["开始 / 继续执行", "Execution started or resumed", "active"],
  waiting_review: ["等待人工验收", "Awaiting approval", "active"],
  waiting_collaboration: ["等待协作提交", "Awaiting collaboration", "active"],
  waiting_manual: ["等待人工提交", "Awaiting manual result", "active"],
  waiting_script: ["等待脚本批准", "Awaiting script approval", "active"],
  completed: ["工作流已完成", "Workflow completed", "success"],
  blocked: ["执行受阻，待核对", "Execution blocked", "danger"],
  cancelled: ["工作流已取消", "Workflow cancelled", "neutral"],
  pause_requested: ["已请求暂停", "Pause requested", "neutral"],
  paused: ["工作流已暂停", "Workflow paused", "neutral"],
  cancel_requested: ["已请求取消", "Cancellation requested", "neutral"],
};
export function formatWorkflowEvent(
  event: WorkflowRunEvent,
  names: Record<string, string>,
  zh: boolean,
) {
  const detail = event.detail;
  const pick = (label: Label) => label[zh ? 0 : 1];
  const title: Label =
    event.type === "state"
      ? (states[event.toState ?? ""] ?? ["状态已更新", "Status updated", "neutral"])
      : event.type === "human_decision"
        ? detail?.decision === "approve"
          ? ["人工验收通过", "Human approval passed", "success"]
          : detail?.decision === "reject"
            ? ["人工验收驳回", "Human approval rejected", "danger"]
            : ["人工验收记录", "Human review recorded", "neutral"]
        : (events[event.type] ?? ["工作流活动", "Workflow activity", "neutral"]);
  const date = new Date(event.createdAt);
  const time = Number.isNaN(date.valueOf())
    ? "—"
    : new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(date);
  return {
    title: pick(title),
    tone: title[2],
    time,
    stage: event.stageId ? (names[event.stageId] ?? null) : null,
    reason:
      typeof detail?.reason === "string" && detail.reason.trim() ? detail.reason.trim() : null,
  };
}

export function artifactViewKind(
  path: string,
): "markdown" | "text" | "image" | "pdf" | "unsupported" {
  const extension = path.split(".").at(-1)?.toLowerCase();
  if (["md", "markdown", "mdx"].includes(extension ?? "")) return "markdown";
  if (["png", "jpg", "jpeg", "webp", "gif", "bmp", "heic", "heif"].includes(extension ?? ""))
    return "image";
  if (extension === "pdf") return "pdf";
  if (
    [
      "txt",
      "json",
      "jsonl",
      "csv",
      "tsv",
      "yaml",
      "yml",
      "toml",
      "xml",
      "html",
      "htm",
      "log",
      "ts",
      "tsx",
      "js",
      "jsx",
      "py",
      "rs",
      "swift",
      "kt",
      "java",
      "go",
      "c",
      "cpp",
      "h",
      "css",
      "sh",
      "sql",
      "ini",
    ].includes(extension ?? "")
  )
    return "text";
  return "unsupported";
}

export function formatArtifactSize(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Number((size / 1024).toFixed(1))} KB`;
  return `${Number((size / (1024 * 1024)).toFixed(1))} MB`;
}
