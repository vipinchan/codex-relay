import { z } from "zod";

import type { InputAnswerKind, PendingInputRequestQuestion } from "./api-schema.js";
import type { AppServerRequest, AppServerThreadStartParams } from "./app-server.js";

const modes = ["single", "multi", "text"] as const;
const name = "relay_ask_user";
const optionSchema = z.object({
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().max(300).optional(),
});
const questionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  header: z.string().trim().min(1).max(120).optional(),
  question: z.string().trim().min(1).max(500),
  context: z.string().trim().min(1).max(12000).optional(),
  mode: z.enum(modes),
  options: z.array(optionSchema).max(10).optional(),
});
const argumentsSchema = z.object({
  questions: z.array(questionSchema).min(1).max(3),
});

export const clarificationTool = {
  type: "function",
  name,
  description:
    "Ask the user for information or a decision that materially affects the task. Use single for mutually exclusive choices, multi for independently selectable answers, or text for free-form input. Ask the most important unresolved question first. Include the full decision criteria and relevant artifact paths in context before asking for confirmation; explain in chat first. Read answerKinds: choice means an actual selected option; clarification means a typed question or supplement, not agreement, even if its text matches an option; text is information, not a decision. Explain and re-ask unresolved decisions using the same question id. If the user cancels, do not treat any option as their choice.",
  inputSchema: z.toJSONSchema(argumentsSchema),
} satisfies NonNullable<AppServerThreadStartParams["dynamicTools"]>[number];

export function isClarificationRequest(request: AppServerRequest) {
  const params = request.params;
  return (
    request.method === "item/tool/call" &&
    params !== null &&
    typeof params === "object" &&
    "tool" in params &&
    params.tool === name
  );
}

export function clarificationQuestions(value: unknown): PendingInputRequestQuestion[] | undefined {
  const parsed = argumentsSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const { questions } = parsed.data;
  if (new Set(questions.map((question) => question.id)).size !== questions.length) return undefined;
  if (
    questions.some(({ mode, options = [] }) =>
      mode === "text"
        ? options.length > 0
        : options.length < 2 || new Set(options.map(({ label }) => label)).size !== options.length,
    )
  )
    return undefined;
  return questions;
}

export function clarificationResponse(
  questions: PendingInputRequestQuestion[],
  values?: string[][],
  kinds?: InputAnswerKind[],
) {
  if (kinds && (!values || kinds.length !== questions.length))
    throw new Error("Invalid answer kind count.");
  const result =
    values === undefined
      ? { cancelled: true }
      : {
          answers: Object.fromEntries(
            questions.map((question, index) => {
              const answers = values[index]?.map((value) => value.trim()) ?? [];
              if (
                answers.length === 0 ||
                answers.some((value) => !value || value.length > 4000) ||
                new Set(answers).size !== answers.length ||
                (question.mode === "multi"
                  ? answers.length > 1 &&
                    answers.some((value) => !question.options?.some(({ label }) => label === value))
                  : answers.length !== 1)
              ) {
                throw new Error("Invalid answer for the clarification request.");
              }
              const kind = kinds?.[index];
              if (
                (kind === "choice" &&
                  (question.mode === "text" ||
                    answers.some(
                      (value) => !question.options?.some((option) => option.label === value),
                    ))) ||
                (kind === "text" && question.mode !== "text") ||
                (kind === "clarification" && (question.mode === "text" || answers.length !== 1))
              ) {
                throw new Error("Invalid answer kind for the clarification request.");
              }
              return [question.id, answers];
            }),
          ),
          ...(kinds
            ? { answerKinds: Object.fromEntries(questions.map((q, i) => [q.id, kinds[i]])) }
            : {}),
        };
  if (values && values.length !== questions.length) throw new Error("Invalid answer count.");
  return { success: true, contentItems: [{ type: "inputText", text: JSON.stringify(result) }] };
}
