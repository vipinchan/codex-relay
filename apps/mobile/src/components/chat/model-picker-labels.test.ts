import { expect, it } from "vitest";
import { modelPickerLabel } from "./model-picker-labels";

it("localizes static model picker labels and keeps service-provided descriptions unchanged", () => {
  expect(modelPickerLabel("Advanced", true)).toBe("高级设置");
  expect(modelPickerLabel("Extra High", true)).toBe("极高");
  expect(modelPickerLabel("Ultra", true)).toBe("超强");
  expect(modelPickerLabel("Standard", true)).toBe("标准");
  expect(modelPickerLabel("Standard speed and usage", true)).toBe("标准速度与用量");
  expect(modelPickerLabel("6.2 Sol", true)).toBe("6.2 Sol");
  expect(modelPickerLabel("Service-specific description", true)).toBe(
    "Service-specific description",
  );
  expect(modelPickerLabel("Advanced", false)).toBe("Advanced");
});
