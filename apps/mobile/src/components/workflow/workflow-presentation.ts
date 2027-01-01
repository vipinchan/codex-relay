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
  collaboration_requested: ["进入人机协作", "Human collaboration requested", "active"],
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

// Workflow state is authoritative. A completed turn is not a passed gate.
export function workflowStageNextAction(state: string): [string, string] {
  const actions: Record<string, [string, string]> = {
    waiting_review: [
      "请审核本阶段产物；需要补充内容可返回协作，不合格则驳回返工。",
      "Review the deliverables; approve only when issues are resolved, or request revision.",
    ],
    waiting_collaboration: [
      "进入节点会话沟通需求；完成后由你提交验收。",
      "Discuss requirements in the stage session, then submit for review.",
    ],
    running: [
      "BOT 正在执行，等待产物或打开会话查看进度。",
      "The BOT is running. Wait for deliverables or open the session for progress.",
    ],
    reviewing: ["等待评审 BOT 完成审核。", "Wait for the reviewing BOT."],
    waiting_manual: [
      "提交本阶段人工产物，再进行验收。",
      "Submit the manual deliverable for review.",
    ],
    waiting_script: [
      "检查脚本与权限，再批准执行。",
      "Review the script and permissions before approving execution.",
    ],
    accepted: [
      "本阶段已验收；如需修改，可修订并查看受影响的下游节点。",
      "Stage accepted. Revise it if necessary and review downstream impact.",
    ],
    rejected: ["根据驳回意见返工。", "Revise according to the rejection reason."],
    failed: ["查看失败原因，再决定是否重试。", "Inspect the failure before retrying."],
    blocked: [
      "核对原执行结果，禁止盲目重复提交。",
      "Reconcile the original execution before retrying.",
    ],
    pending: [
      "等待前序阶段通过，尚无产物。",
      "Wait for previous stages to pass; no deliverables yet.",
    ],
    cancelled: ["本阶段已取消。", "Stage cancelled."],
  };
  return actions[state] ?? ["等待工作流状态更新。", "Wait for the workflow to update."];
}

/** Progress represents accepted stages, not the transient execution state. */
export function workflowStageProgressColor(
  state: string,
  theme: { successStrong: string; dangerStrong: string; borderStrong: string },
) {
  if (state === "accepted") return theme.successStrong;
  if (["failed", "blocked", "rejected"].includes(state)) return theme.dangerStrong;
  return theme.borderStrong;
}

const runStateLabels: Record<string, [string, string]> = {
  draft: ["草稿", "Draft"],
  running: ["执行中", "Running"],
  waiting_review: ["待验收", "Review"],
  waiting_collaboration: ["待协作 / 提交", "Awaiting collaboration"],
  waiting_manual: ["待人工提交", "Waiting for manual result"],
  waiting_script: ["待批准脚本", "Script approval required"],
  completed: ["已完成", "Completed"],
  blocked: ["已阻塞", "Blocked"],
  cancelled: ["已取消", "Cancelled"],
  paused: ["已暂停", "Paused"],
  pause_requested: ["当前阶段结束后暂停", "Pausing at stage boundary"],
  cancel_requested: ["取消中，等待 Codex 终态", "Cancelling; waiting for Codex"],
};
export function workflowStateLabel(state: string, localize: (zh: string, en: string) => string) {
  const label = runStateLabels[state];
  return label ? localize(...label) : state;
}
