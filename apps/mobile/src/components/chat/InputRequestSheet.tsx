import { isChineseAppLocale } from "@/lib/app-locale";
import type { InputAnswerKind } from "codex-relay/api-schema";
import { useRef, useState } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";

import {
  AppBottomSheet,
  AppBottomSheetTextInput,
  SheetActionRow,
  SheetSelectedDot,
} from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { Icon } from "@/components/ui/icon";
import { useTheme } from "@/hooks/use-theme";

import {
  inputRequestAnswers,
  inputRequestAnswerKinds,
  inputRequestStep,
  type InputRequestQuestion,
} from "./input-request-answers";

const zh = isChineseAppLocale;
const tr = (chinese: string, english: string) => (zh ? chinese : english);

export function InputRequestSheet({
  questions,
  onSubmit,
  onSkip,
  autoOpen = false,
}: {
  questions: InputRequestQuestion[];
  onSubmit: (answers: string[][], kinds: InputAnswerKind[]) => Promise<boolean>;
  onSkip: () => Promise<boolean>;
  autoOpen?: boolean;
}) {
  const [visible, setVisible] = useState(autoOpen);
  const [busy, setBusy] = useState(false);
  const [questionIndex, setQuestionIndex] = useState(0);
  const inFlight = useRef(false);
  const [drafts, setDrafts] = useState(new Map<string, { picks: string[]; text: string }>());
  const theme = useTheme();
  const answerMap = new Map(
    Array.from(drafts, ([id, draft]) => [id, draft.text.trim() ? [draft.text] : draft.picks]),
  );
  const answers = inputRequestAnswers(questions, answerMap);
  const kinds = inputRequestAnswerKinds(questions, drafts);
  const step = inputRequestStep(questions, answerMap, questionIndex);

  async function finish(action: () => Promise<boolean>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (await action()) setVisible(false);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={styles.container}>
      <Button size="sm" variant="secondary" disabled={busy} onPress={() => setVisible(true)}>
        <Text numberOfLines={2}>
          {questions[questionIndex]?.question ?? tr("回答问题", "Answer questions")}
        </Text>
      </Button>
      <AppBottomSheet
        title={
          tr("回答问题", "Answer questions") +
          (questions.length > 1 ? ` · ${questionIndex + 1}/${questions.length}` : "")
        }
        visible={visible}
        onClose={() => setVisible(false)}
      >
        {questions.slice(questionIndex, questionIndex + 1).map((question) => {
          const draft = drafts.get(question.id);
          const picks = draft?.picks ?? [];
          const multi = question.mode === "multi";
          return (
            <View key={question.id} style={styles.question}>
              {question.header ? <Text style={styles.header}>{question.header}</Text> : null}
              <Text>{question.question}</Text>
              {question.context ? (
                <View style={styles.context}>
                  <Text style={styles.header}>
                    {tr("确认依据与相关材料", "Decision context and materials")}
                  </Text>
                  <Text selectable>{question.context}</Text>
                </View>
              ) : null}
              <Text style={styles.hint}>
                {tr(
                  "可关闭面板，查看原会话与文件后再回答。",
                  "Close this sheet to review chat and files, then return.",
                )}
              </Text>
              {multi ? (
                <Text style={styles.hint}>{tr("可选多项", "Select all that apply")}</Text>
              ) : null}
              {question.options?.map((option) => {
                const selected = picks.includes(option.label);
                return (
                  <SheetActionRow
                    key={option.label}
                    accessibilityLabel={option.label}
                    accessibilityRole={multi ? "checkbox" : "radio"}
                    disabled={busy}
                    icon="chevronRight"
                    selected={selected}
                    title={option.label}
                    subtitle={option.description}
                    trailing={
                      multi ? (
                        <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                          {selected ? <Icon name="check" size={12} tintColor={theme.text} /> : null}
                        </View>
                      ) : (
                        <SheetSelectedDot selected={selected} />
                      )
                    }
                    onPress={() =>
                      setDrafts((current) => {
                        const existing = current.get(question.id)?.picks ?? [];
                        const next = multi
                          ? existing.includes(option.label)
                            ? existing.filter((pick) => pick !== option.label)
                            : [...existing, option.label]
                          : [option.label];
                        return new Map(current).set(question.id, { picks: next, text: "" });
                      })
                    }
                  />
                );
              })}
              <AppBottomSheetTextInput
                accessibilityLabel={`${tr("你的回答", "Your answer")}: ${question.question}`}
                editable={!busy}
                multiline
                maxLength={4000}
                placeholder={
                  question.options?.length
                    ? tr(
                        "补充信息或追问（不代表同意）",
                        "Add context or ask a question (not approval)",
                      )
                    : tr("请输入答案", "Type your answer")
                }
                placeholderTextColor={theme.inputPlaceholder}
                value={draft?.text ?? ""}
                style={styles.input}
                onChangeText={(text) =>
                  setDrafts((current) => new Map(current).set(question.id, { picks: [], text }))
                }
              />
            </View>
          );
        })}
        <View style={styles.actions}>
          <Button variant="secondary" disabled={busy} onPress={() => void finish(onSkip)}>
            <Text>{tr("跳过", "Skip")}</Text>
          </Button>
          {questionIndex > 0 ? (
            <Button
              variant="secondary"
              disabled={busy}
              onPress={() => setQuestionIndex((index) => index - 1)}
            >
              <Text>{tr("上一项", "Previous")}</Text>
            </Button>
          ) : null}
          <Button
            disabled={busy || !step.canAdvance}
            onPress={() => {
              if (!step.last) setQuestionIndex((index) => index + 1);
              else if (answers) void finish(() => onSubmit(answers, kinds));
            }}
          >
            <Text>
              {step.last
                ? kinds[questionIndex] === "clarification"
                  ? tr("发送补充/追问", "Send follow-up")
                  : kinds[questionIndex] === "choice"
                    ? tr("提交选择", "Submit choice")
                    : tr("提交回答", "Submit answer")
                : tr("下一项", "Next")}
            </Text>
          </Button>
        </View>
      </AppBottomSheet>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { padding: 8 },
  question: { gap: 8, marginHorizontal: 16, paddingVertical: 10 },
  header: { color: theme.textSecondary, fontSize: 12 },
  hint: { color: theme.textSecondary },
  context: { padding: 12, gap: 6, borderRadius: 8, backgroundColor: theme.backgroundElement },
  checkbox: {
    width: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.textSecondary,
    borderRadius: 4,
  },
  checkboxSelected: { borderColor: theme.accent, backgroundColor: theme.backgroundSelected },
  input: {
    minHeight: 44,
    padding: 10,
    borderRadius: 10,
    backgroundColor: theme.backgroundElement,
    color: theme.text,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    padding: 16,
  },
}));
