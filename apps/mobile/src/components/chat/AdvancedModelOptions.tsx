import { isChineseAppLocale } from "@/lib/app-locale";
import { modelPickerLabel } from "./model-picker-labels";
import { useTheme } from "@/hooks/use-theme";
import type { CodexModel, ReasoningEffort } from "codex-relay/api-schema";

import { SheetActionRow, SheetSelectedDot } from "@/components/ui/bottom-sheet";

import { AdvancedSummaryRow } from "./AdvancedSummaryRow";
import {
  reasoningDisplayOptions,
  reasoningEffortForModel,
  reasoningTitle,
  shortModelLabel,
  speedDisplayOptions,
} from "./model-picker-options";

export type AdvancedSection = "effort" | "model" | "speed";

export function AdvancedModelOptions({
  activeSection,
  activeModel,
  models,
  onModelSelect,
  onReasoningSelect,
  onSectionChange,
  onServiceTierChange,
  selectedModel,
  selectedReasoningEffort,
  selectedServiceTier,
}: {
  activeSection: AdvancedSection | undefined;
  activeModel: CodexModel | undefined;
  models: CodexModel[];
  onModelSelect: (model: string, reasoningEffort?: ReasoningEffort) => void;
  onReasoningSelect: (reasoningEffort: ReasoningEffort) => void;
  onSectionChange: (section: AdvancedSection | undefined) => void;
  onServiceTierChange: (serviceTier: string | undefined) => void;
  selectedModel: string | undefined;
  selectedReasoningEffort: ReasoningEffort | undefined;
  selectedServiceTier: string | undefined;
}) {
  const theme = useTheme();
  const label = (value: string) => modelPickerLabel(value, isChineseAppLocale);
  const reasoningOptions = reasoningDisplayOptions(
    activeModel,
    Boolean(selectedModel && !activeModel),
  );
  const speedOptions = speedDisplayOptions(activeModel, selectedServiceTier);
  const speedLabel =
    speedOptions.find((option) => option.value === selectedServiceTier)?.label ?? "Standard";

  function toggleSection(section: AdvancedSection) {
    onSectionChange(activeSection === section ? undefined : section);
  }

  return (
    <>
      <AdvancedSummaryRow
        expanded={activeSection === "model"}
        label={label("Model")}
        onPress={() => toggleSection("model")}
        value={shortModelLabel(activeModel, selectedModel ?? label("Default"))}
      />
      {activeSection === "model"
        ? models.map((model) => {
            const selected = model.model === activeModel?.model;
            return (
              <SheetActionRow
                key={model.model}
                accessibilityLabel={`${label("Model")} ${model.displayName}`}
                icon="model"
                onPress={() =>
                  onModelSelect(
                    model.model,
                    reasoningEffortForModel(model, selectedReasoningEffort),
                  )
                }
                selected={selected}
                subtitle={model.description ?? model.model}
                subtitleNumberOfLines={2}
                title={model.displayName}
                trailing={<SheetSelectedDot selected={selected} />}
              />
            );
          })
        : null}

      <AdvancedSummaryRow
        expanded={activeSection === "effort"}
        label={label("Effort")}
        onPress={() => toggleSection("effort")}
        value={
          selectedReasoningEffort
            ? label(reasoningTitle(selectedReasoningEffort))
            : label("Default")
        }
      />
      {activeSection === "effort" && reasoningOptions.length > 0 ? (
        <>
          {reasoningOptions.map((option) => {
            const selected = option.value === selectedReasoningEffort;
            return (
              <SheetActionRow
                key={option.value}
                accessibilityLabel={`${label("Effort")} ${label(option.label)}`}
                icon="controls"
                onPress={() => onReasoningSelect(option.value)}
                selected={selected}
                subtitle={option.subtitle ? label(option.subtitle) : undefined}
                subtitleNumberOfLines={2}
                title={label(option.label)}
                trailing={<SheetSelectedDot selected={selected} />}
              />
            );
          })}
        </>
      ) : null}

      <AdvancedSummaryRow
        expanded={activeSection === "speed"}
        label={label("Speed")}
        onPress={() => toggleSection("speed")}
        value={label(speedLabel)}
      />
      {activeSection === "speed"
        ? speedOptions.map((option) => {
            const selected = option.value === selectedServiceTier;
            return (
              <SheetActionRow
                key={option.value ?? "standard"}
                accessibilityLabel={`${label("Speed")} ${label(option.label)}`}
                icon={option.value ? "fast" : "controls"}
                iconBackgroundColor={option.value ? theme.warningSoft : undefined}
                iconTintColor={option.value ? theme.warning : undefined}
                onPress={() => onServiceTierChange(option.value)}
                selected={selected}
                selectedTitleColor={option.value ? theme.warning : undefined}
                subtitle={option.subtitle ? label(option.subtitle) : undefined}
                subtitleNumberOfLines={2}
                title={label(option.label)}
                trailing={<SheetSelectedDot selected={selected} />}
              />
            );
          })
        : null}
    </>
  );
}
