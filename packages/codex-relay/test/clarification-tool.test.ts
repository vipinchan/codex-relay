import { describe, expect, it } from "vitest";

import { clarificationQuestions, clarificationResponse } from "../src/clarification-tool.js";

describe("Relay clarification tool", () => {
  const questions = [
    {
      id: "topics",
      question: "Which topics?",
      mode: "multi" as const,
      options: [{ label: "Costs" }, { label: "Risks" }],
    },
    { id: "context", question: "What else?", mode: "text" as const },
  ];

  it("preserves the mode and sends a separate value for every selection", () => {
    expect(clarificationQuestions({ questions })).toEqual(questions);
    const response = clarificationResponse(questions, [["Costs", "Risks"], ["Some context"]]);
    expect(JSON.parse(response.contentItems[0].text)).toEqual({
      answers: { topics: ["Costs", "Risks"], context: ["Some context"] },
    });
  });

  it("keeps a typed follow-up distinct from an option click even if it matches the option label", () => {
    const question = [
      {
        id: "gate",
        question: "Approve the criteria?",
        mode: "single" as const,
        context: "Criteria: compare each image against the five approved pages.",
        options: [{ label: "Yes" }, { label: "No" }],
      },
    ];
    expect(clarificationQuestions({ questions: question })).toEqual(question);
    expect(
      JSON.parse(
        clarificationResponse(question, [["Yes"]], ["clarification"]).contentItems[0].text,
      ),
    ).toMatchObject({ answers: { gate: ["Yes"] }, answerKinds: { gate: "clarification" } });
    expect(
      JSON.parse(clarificationResponse(question, [["Yes"]], ["choice"]).contentItems[0].text),
    ).toMatchObject({ answerKinds: { gate: "choice" } });
    expect(() => clarificationResponse(question, [["What criteria?"]], ["choice"])).toThrow();
  });

  it("rejects invalid options and duplicate question IDs", () => {
    expect(clarificationQuestions({ questions: [questions[0], questions[0]] })).toBeUndefined();
    expect(() => clarificationResponse(questions, [["Costs", "Unknown"], [""]])).toThrow(
      "Invalid answer for the clarification request.",
    );
  });

  it("reports cancellation without providing inferred answers", () => {
    expect(JSON.parse(clarificationResponse(questions).contentItems[0].text)).toEqual({
      cancelled: true,
    });
  });
});
