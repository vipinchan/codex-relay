import type { InputAnswerKind } from "codex-relay/api-schema";

export type InputRequestQuestion = {
  id: string;
  question: string;
  header?: string;
  context?: string;
  mode?: "single" | "multi" | "text";
  options?: { label: string; description?: string }[];
};

export function inputRequestQuestions(value: unknown): InputRequestQuestion[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const question = item as Record<string, unknown>;
    if (typeof question.id !== "string" || typeof question.question !== "string") return [];
    const options = Array.isArray(question.options)
      ? question.options.flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const option = item as Record<string, unknown>;
          if (typeof option.label !== "string") return [];
          return [
            {
              label: option.label,
              ...(typeof option.description === "string"
                ? { description: option.description }
                : {}),
            },
          ];
        })
      : undefined;
    return [
      {
        id: question.id,
        question: question.question,
        ...(typeof question.context === "string" ? { context: question.context } : {}),
        ...(typeof question.header === "string" ? { header: question.header } : {}),
        ...(question.mode === "single" || question.mode === "multi" || question.mode === "text"
          ? { mode: question.mode }
          : {}),
        ...(options ? { options } : {}),
      },
    ];
  });
}

export function inputRequestAnswers(
  questions: InputRequestQuestion[],
  answers: ReadonlyMap<string, readonly string[]>,
): string[][] | undefined {
  const result = questions.map((question) =>
    (answers.get(question.id) ?? []).map((answer) => answer.trim()).filter(Boolean),
  );
  return result.length > 0 && result.every((group) => group.length > 0) ? result : undefined;
}

// Navigate a single request sequentially; send the complete answer set only on its last step.
export function inputRequestStep(
  questions: InputRequestQuestion[],
  answers: ReadonlyMap<string, readonly string[]>,
  index: number,
) {
  const last = index === questions.length - 1;
  const canAdvance =
    !!questions[index] &&
    !!inputRequestAnswers(last ? questions : questions.slice(0, index + 1), answers);
  return { last, canAdvance };
}

export function inputRequestAnswerKinds(
  questions: InputRequestQuestion[],
  drafts: ReadonlyMap<string, { picks: string[]; text: string }>,
): InputAnswerKind[] {
  return questions.map((q) =>
    q.mode === "text" ? "text" : drafts.get(q.id)?.text.trim() ? "clarification" : "choice",
  );
}

export function inputRequestResolutionLabel(
  kinds: unknown,
  summary: string,
  decision: string,
  zh: boolean,
) {
  if (decision === "cancel" || decision === "deny") return zh ? "已跳过" : "Skipped";
  const values = Array.isArray(kinds) ? kinds : [];
  const prefix = values.includes("clarification")
    ? zh
      ? "已补充/追问"
      : "Follow-up"
    : values.length > 0 && values.every((k) => k === "choice")
      ? zh
        ? "已选择"
        : "Selected"
      : zh
        ? "已回复"
        : "Responded";
  return summary ? prefix + (zh ? "：" : ": ") + summary : prefix;
}
