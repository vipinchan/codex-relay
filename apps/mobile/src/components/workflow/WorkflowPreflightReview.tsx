import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { BotPage, BotPrimaryButton, botError, botText } from "@/components/bots/bot-ui";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/use-theme";
import type { WorkflowPreflightResponse } from "codex-relay/api-schema";
export function WorkflowWizardSteps({ step }: { step: 1 | 2 | 3 | 4 }) {
  const theme = useTheme();
  const labels = [
    botText("选模板", "Template"),
    botText("实例配置", "Configuration"),
    botText("角色与资源", "Roles & resources"),
    botText("启动检查", "Review"),
  ];
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 4 }}>
      {labels.map((label, index) => (
        <View
          key={label}
          accessibilityLabel={label}
          accessibilityState={{ selected: step === index + 1 }}
          style={{ flex: 1, alignItems: "center", gap: 5 }}
        >
          <View
            style={{
              width: 30,
              height: 30,
              borderRadius: 15,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: step >= index + 1 ? theme.accent : theme.backgroundElement,
            }}
          >
            <Text
              style={{
                fontWeight: "600",
                color: step >= index + 1 ? theme.background : theme.textSecondary,
              }}
            >
              {index + 1}
            </Text>
          </View>
          <Text
            style={{
              textAlign: "center",
              fontSize: 12,
              color: step === index + 1 ? theme.accent : theme.textSecondary,
              fontWeight: step === index + 1 ? "600" : "400",
            }}
          >
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function WorkflowWizardActions({
  onBack,
  onNext,
  nextLabel,
  backLabel,
  disabled,
  backDisabled,
}: {
  onBack: () => void;
  onNext: () => void;
  nextLabel: string;
  backLabel?: string;
  disabled?: boolean;
  backDisabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 10, alignItems: "stretch", marginTop: 8 }}>
      <Pressable
        accessibilityRole="button"
        disabled={backDisabled}
        onPress={onBack}
        style={{
          flex: 1,
          minHeight: 46,
          borderRadius: 12,
          borderColor: theme.borderSubtle,
          borderWidth: 1,
          justifyContent: "center",
          alignItems: "center",
          opacity: backDisabled ? 0.45 : 1,
        }}
      >
        <Text style={{ color: theme.text, fontWeight: "600" }}>
          {backLabel ?? botText("上一步", "Previous")}
        </Text>
      </Pressable>
      <View style={{ flex: 1 }}>
        <BotPrimaryButton label={nextLabel} disabled={disabled} onPress={onNext} />
      </View>
    </View>
  );
}

export function WorkflowPreflightReview({
  preview,
  stepLabel,
  onConfirm,
  onBack,
}: {
  preview: WorkflowPreflightResponse;
  stepLabel?: string;
  onConfirm: () => Promise<void>;
  onBack: () => void;
}) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <BotPage
      title={botText("实例创建确认", "Confirm instance creation")}
      onBack={() => {
        if (!busy) onBack();
      }}
    >
      <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
        {stepLabel ? <WorkflowWizardSteps step={4} /> : null}
        <Text style={{ fontWeight: "600" }}>
          {preview.name} · v{preview.templateVersion}
        </Text>
        <Text selectable>
          {botText("工作目录", "Workspace")}: {preview.workspacePath}
        </Text>
        <Text>
          {botText(
            "普通模式：沿用 Codex/BOT 的既有模型与权限配置，不新增授权。实际模型可用性在执行时由 Codex 验证。",
            "Ordinary mode: reuse existing Codex/BOT model and permission settings. No new access is granted. Codex verifies runtime availability on execution.",
          )}
        </Text>
        {preview.templateDescription ? (
          <Text>
            {botText("模板说明", "Template description")}: {preview.templateDescription}
          </Text>
        ) : null}
        {preview.description ? <Text>{preview.description}</Text> : null}
        {preview.dataClassification ? (
          <Text>
            {botText("数据分类", "Data classification")}:{" "}
            {preview.dataClassification === "internal"
              ? botText("内部资料，已确认处理范围", "Internal, scope confirmed")
              : botText("非敏感演示", "Non-sensitive demo")}
          </Text>
        ) : null}
        {preview.materialRefs?.map((m) => (
          <View key={m.path}>
            <Text>
              {m.path} · {m.size} B
            </Text>
            <Text selectable style={{ color: theme.textSecondary }}>
              SHA256 {m.sha256}
            </Text>
          </View>
        ))}
        {preview.materialRefs?.length ? (
          <Text>
            {botText(
              "仅登记原始文件引用和指纹；原文件变化将阻断执行。沿用 Codex 权限，不是安全隔离。",
              "Only references and fingerprints are registered; changed sources block execution. Existing Codex permissions apply; this is not isolation.",
            )}
          </Text>
        ) : null}
        <Text style={{ fontWeight: "600" }}>{botText("关联 BOT", "BOT roles")}</Text>
        {preview.roles.map((r) => (
          <View key={r.id}>
            <Text>
              {r.name} · {r.model ?? botText("Codex 默认模型", "Codex default model")}
            </Text>
            <Text style={{ color: theme.textSecondary }}>{r.runtimeMode}</Text>
          </View>
        ))}
        <View
          style={{ gap: 6, padding: 12, borderRadius: 8, backgroundColor: theme.backgroundElement }}
        >
          <Text style={{ fontWeight: "600" }}>
            {botText("BOT 工作目录规划", "BOT workspace plan")}
          </Text>
          {preview.roles.length ? (
            <>
              <Text selectable style={{ color: theme.textSecondary }}>
                {preview.workspacePath.replace(/\/+$/, "")}/.relay/workflows/
                {botText("<实例ID>", "<instance ID>")}/bots/
                {botText("<BOT名--ID>", "<BOT name--ID>")}/
                {preview.kind === "pipeline" && preview.steps.some((s) => s.fanout)
                  ? botText(
                      "[stages/<阶段ID>/ 或 tasks/<任务ID>/]",
                      "[stages/<stage ID>/ or tasks/<task ID>/]",
                    )
                  : ""}
                sessions/{botText("<会话ID>", "<session ID>")}
              </Text>
              <Text style={{ color: theme.textSecondary }}>
                {botText(
                  "执行时自动分配，继承实例项目目录；实际目录以会话记录为准。",
                  "Assigned on execution under the instance workspace; actual paths appear in session records.",
                )}
              </Text>
            </>
          ) : (
            <Text style={{ color: theme.textSecondary }}>
              {botText(
                "当前无 BOT 执行，不创建 BOT 会话目录。",
                "No BOT execution; no BOT session directory is created.",
              )}
            </Text>
          )}
        </View>
        {preview.steps.length ? (
          <Text style={{ fontWeight: "600" }}>{botText("阶段与门禁", "Stages and gates")}</Text>
        ) : null}
        {preview.steps.map((s, i) => (
          <View key={i}>
            <Text>
              {i + 1}. {s.name} · {s.executorKind}
            </Text>
            <Text style={{ color: theme.textSecondary }}>
              {[
                preview.roles.find((r) => r.id === s.botId)?.name,
                s.interactionMode === "collaborative"
                  ? botText("协作执行", "Collaborative")
                  : undefined,
                s.validatorId,
                s.autoReworkLimit
                  ? botText("自动返工上限", "Auto rework limit") + " " + s.autoReworkLimit
                  : undefined,
                s.fanout
                  ? s.fanout.sessionMode === "shared"
                    ? botText("共用会话逐项验收", "Shared session, per-task review")
                    : botText("并行上限", "Parallel limit") + " " + s.fanout.concurrencyLimit
                  : undefined,
                s.reviewerBotId
                  ? "Reviewer: " + preview.roles.find((r) => r.id === s.reviewerBotId)?.name
                  : undefined,
                s.requireApproval
                  ? botText("人审", "Human review")
                  : botText("自动门禁", "Automatic gates"),
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {s.inputRefs !== undefined ? (
              <Text style={{ color: theme.textSecondary }}>
                {botText("上游成果", "Upstream inputs")}:{" "}
                {s.inputRefs.length
                  ? s.inputRefs
                      .map(
                        (r) =>
                          r.sourceStageIndex +
                          1 +
                          ". " +
                          preview.steps[r.sourceStageIndex]?.name +
                          (r.path ? " / " + r.path : ""),
                      )
                      .join("; ")
                  : botText("未选择", "None selected")}
              </Text>
            ) : null}
          </View>
        ))}
        <Text selectable style={{ color: theme.textSecondary }}>
          SHA256 {preview.digest}
        </Text>
        {error ? <Text style={{ color: theme.danger }}>{error}</Text> : null}
        <WorkflowWizardActions
          nextLabel={botText("确认创建实例", "Confirm create instance")}
          disabled={busy}
          backDisabled={busy}
          onBack={onBack}
          onNext={() => {
            setBusy(true);
            setError("");
            void onConfirm()
              .catch((e) => setError(botError(e)))
              .finally(() => setBusy(false));
          }}
        />
      </ScrollView>
    </BotPage>
  );
}
