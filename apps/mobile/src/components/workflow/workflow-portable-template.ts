import {
  WorkflowPortableTemplateSchema,
  type WorkflowPortableTemplate,
} from "codex-relay/api-schema";
// Explicit import only; never creates an instance or invokes a BOT.
export function parsePortableTemplate(
  text: string,
  kind: WorkflowPortableTemplate["kind"],
): WorkflowPortableTemplate {
  if (text.length > 1_000_000) throw new Error("Template JSON exceeds the maximum size.");
  const data = WorkflowPortableTemplateSchema.parse(JSON.parse(text));
  if (data.kind !== kind) throw new Error("Template type does not match this editor.");
  return data;
}
export function encodePortableTemplate(input: WorkflowPortableTemplate) {
  return JSON.stringify(WorkflowPortableTemplateSchema.parse(input), null, 2);
}
