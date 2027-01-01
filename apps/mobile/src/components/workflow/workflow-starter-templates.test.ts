import { expect, it } from "vitest";
import { workflowStarterTemplate } from "./workflow-starter-templates";
it("provides editable PPT and Coding plans with no pre-created BOT or execution", () => {
  let i = 0;
  const id = () => String(++i);
  const ppt = workflowStarterTemplate("ppt", id),
    coding = workflowStarterTemplate("coding", id);
  expect(ppt.stages).toHaveLength(6);
  expect(coding.stages).toHaveLength(6);
  expect([...ppt.stages, ...coding.stages].every((s) => s.botId === "" && s.requireApproval)).toBe(
    true,
  );
  expect(new Set([...ppt.stages, ...coding.stages].map((s) => s.producerSlotId)).size).toBe(12);
  const parallel = ppt.stages[4]!.fanout!;
  expect(ppt.stages[parallel.sourceStageIndex]!.outputFiles).toContain(parallel.manifestPath);
  expect(parallel.concurrencyLimit).toBe(1);
  expect(parallel.sessionMode).toBe("shared");
});
