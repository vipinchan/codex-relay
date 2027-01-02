import { expect, it } from "vitest";
import { inputRequestStep } from "./input-request-answers";
it("advances one answered question at a time and submits only when all questions are answered", () => {
  const questions = [
    { id: "1", question: "First" },
    { id: "2", question: "Second" },
  ];
  expect(inputRequestStep(questions, new Map(), 0)).toMatchObject({
    canAdvance: false,
    last: false,
  });
  expect(inputRequestStep(questions, new Map([["1", ["A"]]]), 0)).toMatchObject({
    canAdvance: true,
    last: false,
  });
  expect(inputRequestStep(questions, new Map([["1", ["A"]]]), 1)).toMatchObject({
    canAdvance: false,
    last: true,
  });
  expect(
    inputRequestStep(
      questions,
      new Map([
        ["1", ["A"]],
        ["2", ["B"]],
      ]),
      1,
    ),
  ).toMatchObject({ canAdvance: true, last: true });
  expect(inputRequestStep(questions, new Map([["2", ["B"]]]), 1)).toMatchObject({
    canAdvance: false,
    last: true,
  });
});
