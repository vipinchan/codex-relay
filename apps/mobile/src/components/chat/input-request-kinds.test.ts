import { expect, it } from "vitest";
import {
  inputRequestQuestions,
  inputRequestAnswerKinds,
  inputRequestResolutionLabel,
} from "./input-request-answers";
it("retains the decision context and distinguishes typed identical text from a deliberate selection", () => {
  const questions = inputRequestQuestions([
    {
      id: "a",
      question: "Agree?",
      mode: "single",
      options: [{ label: "Yes" }, { label: "No" }],
      context: "Actual review criteria",
    },
    { id: "b", question: "Other details?", mode: "text" },
  ]);
  expect(questions[0]?.context).toBe("Actual review criteria");
  expect(
    inputRequestAnswerKinds(
      questions,
      new Map([
        ["a", { picks: [], text: "Yes" }],
        ["b", { picks: [], text: "detail" }],
      ]),
    ),
  ).toEqual(["clarification", "text"]);
  expect(
    inputRequestAnswerKinds(
      questions,
      new Map([
        ["a", { picks: ["Yes"], text: "" }],
        ["b", { picks: [], text: "detail" }],
      ]),
    ),
  ).toEqual(["choice", "text"]);
  expect(inputRequestResolutionLabel(["clarification"], "What criteria?", "approve", true)).toBe(
    "已补充/追问：What criteria?",
  );
  expect(inputRequestResolutionLabel(["choice"], "Yes", "approve", true)).toBe("已选择：Yes");
  expect(inputRequestResolutionLabel(undefined, "", "approve", true)).toBe("已回复");
});
