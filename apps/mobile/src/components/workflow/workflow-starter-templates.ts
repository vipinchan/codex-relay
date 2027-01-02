import type { WorkflowLightStageDefinition } from "codex-relay/api-schema";
export type WorkflowStarter = "ppt" | "coding";
// Presets are editable data only. No executor, model capability, Bot, or permissions are provisioned automatically.
export function workflowStarterTemplate(kind: WorkflowStarter, id: () => string, zh = true) {
  const name = (a: string, b: string) => (zh ? a : b);
  const stage = (
    title: string,
    instructions: string,
    outputFiles: string[] = [],
  ): WorkflowLightStageDefinition => ({
    name: title,
    instructions,
    outputFiles,
    requireApproval: true,
    autoReworkLimit: 1,
    botId: "",
    producerSlotId: id(),
  });
  if (kind === "ppt") {
    const stages = [
      stage(
        name("G0 需求确认", "G0 Requirements"),
        name(
          "澄清汇报对象、目的、范围、时长、资料来源与交付标准，形成待确认清单。",
          "Clarify audience, purpose, scope, time, sources and deliverables.",
        ),
        ["requirements.md"],
      ),
      stage(
        name("G1 材料精读", "G1 Evidence"),
        name(
          "完整阅读已授权材料，核对事实、数据和原始配图，区分已完成和计划，不虚构。",
          "Read all authorized sources; verify facts, data and visual evidence.",
        ),
        ["evidence.md"],
      ),
      stage(
        name("G2 内容策划", "G2 Page plan"),
        name(
          "形成逐页准确文案与配图规格。输出 pages.json：{tasks:[{key,name,instructions,outputFiles}]}，稳定页号，声明每页完整图片文件。由人确认。",
          "Write verified page copy and visual specifications; output pages.json with stable tasks[{key,name,instructions,outputFiles}]. Each declares one complete image. Require human approval.",
        ),
        ["pages.json"],
      ),
      stage(
        name("G3 样稿与视觉规范", "G3 Visual approval"),
        name(
          "采用真实生图能力生成代表性完整页面，核对图文和原始素材；没有生图能力则阻断，不用程序绘图冒充。人审样稿后锁定规范。",
          "Generate representative full-page samples using a real image tool. Block if unavailable. Review and lock visual rules.",
        ),
        ["visual-standard.md", "sample-cover.png", "sample-content.png"],
      ),
      stage(
        name("G4 逐页生产与验收", "G4 Page production"),
        name(
          "复用已确认内容、样稿和素材；使用真实整页生图能力独立生产每页，逐页核验，失败重做；没有模型能力不得伪造。",
          "Use the approved page plan, samples and source evidence. Generate each complete page with a real image model; verify and retry rejected pages. Block if unavailable.",
        ),
      ),
      stage(
        name("G5 汇总交付", "G5 Package and QA"),
        name(
          "按已验收页号汇总准确产物，完整 PPT/PDF、原图、文稿和验收清单；不改变已生成页面设计。",
          "Package only accepted pages, in order, with PPT/PDF, originals, copy and QA checklist.",
        ),
        ["report.pptx", "report.pdf", "slides.zip", "page-text.md", "acceptance.md"],
      ),
    ];
    stages[4] = {
      ...stages[4]!,
      fanout: {
        sourceStageIndex: 2,
        manifestPath: "pages.json",
        concurrencyLimit: 1,
        sessionMode: "shared",
      },
    };
    return { name: name("PPT Factory · SDD", "PPT Factory · SDD"), stages };
  }
  return {
    name: "AI Coding Factory · SDD",
    stages: [
      stage(
        name("G0 需求与范围", "G0 Requirements"),
        name(
          "澄清目标和约束，确认 PRD 与验收条件；不提前编码。",
          "Clarify scope, constraints, PRD and acceptance criteria before coding.",
        ),
        ["PRD.md"],
      ),
      stage(
        name("G1 架构与风险", "G1 Architecture"),
        name(
          "审计现有代码，优先复用，评估风险并验证关键技术可行性。",
          "Audit existing code, reuse capabilities and prove key technical assumptions.",
        ),
        ["ARCHITECTURE.md"],
      ),
      stage(
        name("G2 技术规格与测试", "G2 Specification"),
        name(
          "形成 SPEC、接口契约、测试用例和任务拆解；逐条可追溯。",
          "Create SPEC, contracts, tests and task plan with traceability.",
        ),
        ["SPEC.md", "TC.md", "TASKS.md"],
      ),
      stage(
        name("G3 开发实现", "G3 Implementation"),
        name(
          "只在获准项目目录实现已验收规格；运行必要测试，不覆盖无关改动，不发布。",
          "Implement approved specifications in the authorized workspace; test without overwriting unrelated work or releasing.",
        ),
        ["IMPLEMENTATION.md"],
      ),
      stage(
        name("G4 独立测试验收", "G4 Verification"),
        name(
          "逐条验收、运行真实测试、区分模拟与实际证据；发现问题返工。",
          "Verify each acceptance criterion; distinguish simulated and real evidence; rework failures.",
        ),
        ["ACCEPTANCE.md"],
      ),
      stage(
        name("G5 交付与复盘", "G5 Delivery"),
        name(
          "整理版本、构建、回归证据、限制、部署步骤及未完成项。未经用户授权不发布或合并。",
          "Prepare version, build, regression evidence, limitations, and deployment instructions. No release or merge without approval.",
        ),
        ["release-notes.md"],
      ),
    ],
  };
}
