import { appText } from "@/lib/app-text";
import type { CodexModel, ReasoningEffort } from "codex-relay/api-schema";
import { useEffect, useState } from "react";

import { AppBottomSheet } from "@/components/ui/bottom-sheet";

import { AdvancedModelOptions, type AdvancedSection } from "./AdvancedModelOptions";
import { modelsForPicker } from "./chat-preview-models";
import { navigateModelPickerBack } from "./model-picker-navigation";
import {
  defaultPowerSelection,
  fastServiceTierForModel,
  modelPickerSheetPresentation,
  powerSelectionsForModels,
  selectedPowerSelection,
  type PowerSelection,
} from "./model-picker-options";
import { PowerSelector } from "./PowerSelector";

export function ChatModelPickerSheet({
  activeModel,
  models,
  onClose,
  onModelSelect,
  onReasoningSelect,
  onServiceTierChange,
  selectedModel,
  selectedReasoningEffort,
  selectedServiceTier,
  visible,
}: {
  activeModel: CodexModel | undefined;
  models: CodexModel[];
  onClose: () => void;
  onModelSelect: (model: string, reasoningEffort?: ReasoningEffort) => void;
  onReasoningSelect: (reasoningEffort: ReasoningEffort) => void;
  onServiceTierChange: (serviceTier: string | undefined) => void;
  selectedModel: string | undefined;
  selectedReasoningEffort: ReasoningEffort | undefined;
  selectedServiceTier: string | undefined;
  visible: boolean;
}) {
  const [viewMode, setViewMode] = useState<"advanced" | "compact">();
  const [advancedSection, setAdvancedSection] = useState<AdvancedSection | undefined>();
  const pickerModels = modelsForPicker(models);
  const effectiveSelectedModel = selectedModel ?? activeModel?.model;
  const pickerActiveModel =
    pickerModels.find((model) => model.model === effectiveSelectedModel) ??
    activeModel ??
    pickerModels.find((model) => model.isDefault) ??
    pickerModels[0];
  const powerSelections = powerSelectionsForModels(pickerModels);
  const selectedPower = selectedPowerSelection(
    powerSelections,
    effectiveSelectedModel,
    selectedReasoningEffort,
  );
  const hasCompactPower = powerSelections.length >= 4;
  const hasCustomSelection = hasCompactPower && Boolean(effectiveSelectedModel) && !selectedPower;
  const showAdvanced =
    !hasCompactPower || viewMode === "advanced" || (viewMode !== "compact" && hasCustomSelection);
  const presentation = modelPickerSheetPresentation(showAdvanced, hasCompactPower);
  const fastServiceTier = fastServiceTierForModel(pickerActiveModel);
  const isFastModeEnabled = Boolean(fastServiceTier && selectedServiceTier === fastServiceTier.id);

  useEffect(() => {
    if (!visible) {
      setViewMode(undefined);
      setAdvancedSection(undefined);
      return;
    }
    if (!hasCompactPower || hasCustomSelection) {
      setViewMode("advanced");
    }
  }, [hasCompactPower, hasCustomSelection, visible]);

  function selectPower(selection: PowerSelection, returnToCompact = false) {
    onModelSelect(selection.model, selection.reasoningEffort);
    if (returnToCompact) {
      setViewMode("compact");
      setAdvancedSection(undefined);
    }
  }

  function returnToCompactPower() {
    if (!selectedPower) {
      const fallback = defaultPowerSelection(powerSelections);
      if (fallback) {
        selectPower(fallback, true);
        return;
      }
    }
    setViewMode("compact");
    setAdvancedSection(undefined);
  }

  function handleBack() {
    navigateModelPickerBack(
      advancedSection,
      () => setAdvancedSection(undefined),
      returnToCompactPower,
    );
  }

  return (
    <AppBottomSheet
      backAccessibilityLabel={
        advancedSection
          ? appText("返回高级设置", "Back to Advanced")
          : appText("返回推理能力", "Back to Power")
      }
      title={showAdvanced ? appText("高级设置", "Advanced") : appText("推理能力", "Power")}
      subtitle={
        showAdvanced
          ? appText(
              "选择模型、推理强度和回复速度。",
              "Choose the model, reasoning effort, and response speed.",
            )
          : appText(
              "在回复速度与推理能力之间取得平衡。",
              "Balance faster replies with smarter reasoning.",
            )
      }
      enableDynamicSizing={presentation.enableDynamicSizing}
      expandedSnapPercent={presentation.expandedSnapPercent}
      initialSnapIndex={presentation.initialSnapIndex}
      onBack={presentation.showBackButton ? handleBack : undefined}
      onClose={onClose}
      scrollable={presentation.scrollable}
      visible={visible}
    >
      {!showAdvanced ? (
        <>
          <PowerSelector
            fastAvailable={Boolean(fastServiceTier)}
            fastEnabled={isFastModeEnabled}
            onAdvancedPress={() => setViewMode("advanced")}
            onFastChange={(enabled) =>
              onServiceTierChange(enabled ? fastServiceTier?.id : undefined)
            }
            onSelect={(selection) => selectPower(selection)}
            selected={selectedPower}
            selections={powerSelections}
          />
        </>
      ) : null}

      {showAdvanced ? (
        <AdvancedModelOptions
          activeSection={advancedSection}
          activeModel={pickerActiveModel}
          models={pickerModels}
          onModelSelect={onModelSelect}
          onReasoningSelect={onReasoningSelect}
          onSectionChange={setAdvancedSection}
          onServiceTierChange={onServiceTierChange}
          selectedModel={effectiveSelectedModel}
          selectedReasoningEffort={selectedReasoningEffort}
          selectedServiceTier={selectedServiceTier}
        />
      ) : null}
    </AppBottomSheet>
  );
}
