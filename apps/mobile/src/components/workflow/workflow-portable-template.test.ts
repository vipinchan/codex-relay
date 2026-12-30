import { expect, it } from "vitest";
import { encodePortableTemplate, parsePortableTemplate } from "./workflow-portable-template";
const id = "00000000-0000-4000-8000-000000000001";
const stage = {
  name: "Plan",
  botId: id,
  instructions: "Plan only",
  requireApproval: true,
  validatorId: "json-object-v1" as const,
};
it("round-trips a portable draft with explicit gates, but no runtime identifiers or policy mutation", () => {
  const original = {
    format: "relay-workflow-template-v1" as const,
    kind: "pipeline" as const,
    name: "Test",
    stages: [stage],
  };
  expect(parsePortableTemplate(encodePortableTemplate(original), "pipeline")).toEqual(original);
  expect(() => parsePortableTemplate(encodePortableTemplate(original), "group")).toThrow();
  expect(() =>
    parsePortableTemplate(JSON.stringify({ ...original, apiKey: "secret" }), "pipeline"),
  ).toThrow();
  expect(() =>
    parsePortableTemplate(
      JSON.stringify({ ...original, stages: [{ ...stage, workspacePath: "/private" }] }),
      "pipeline",
    ),
  ).toThrow();
});
it("only accepts Group member/default relationships and refuses unrelated session data", () => {
  const original = {
    format: "relay-workflow-template-v1" as const,
    kind: "group" as const,
    name: "Team",
    config: { botIds: [id], defaultBotId: id },
  };
  expect(parsePortableTemplate(encodePortableTemplate(original), "group")).toEqual(original);
  expect(() =>
    parsePortableTemplate(
      JSON.stringify({ ...original, config: { ...original.config, threadId: "fake" } }),
      "group",
    ),
  ).toThrow();
  expect(() =>
    parsePortableTemplate(
      JSON.stringify({
        ...original,
        config: { botIds: [id], defaultBotId: "00000000-0000-4000-8000-000000000002" },
      }),
      "group",
    ),
  ).toThrow();
});
