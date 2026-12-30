// Presentation only: keep model IDs, effort values, service tier IDs and host text intact.
const chineseLabels: Record<string, string> = {
  Advanced: "高级设置",
  Power: "推理能力",
  Model: "模型",
  Effort: "推理强度",
  Speed: "回复速度",
  Default: "默认",
  Custom: "自定义",
  Minimal: "最低",
  Low: "低",
  Medium: "中",
  High: "高",
  "Extra High": "极高",
  Max: "最大",
  Ultra: "超强",
  Standard: "标准",
  Fast: "快速",
  "Standard speed and usage": "标准速度与用量",
  "1.5x speed, more usage": "1.5 倍速度，消耗更多额度",
  "Consumes usage limits faster": "更快消耗使用额度",
  "Minimal reasoning for the fastest replies": "最少推理，最快回复",
  "Fast replies with light reasoning": "轻量推理，快速回复",
  "Balanced reasoning for everyday work": "平衡推理，适合日常任务",
  "Deeper reasoning for complex work": "深度推理，适合复杂任务",
  "Extra reasoning for difficult problems": "额外推理，适合困难问题",
  "Maximum reasoning depth for the hardest problems": "最大推理深度，适合高难度问题",
  "Maximum reasoning with automatic task delegation": "最大推理并自动委派任务",
};

export function modelPickerLabel(label: string, chinese: boolean): string {
  return chinese && Object.hasOwn(chineseLabels, label) ? chineseLabels[label]! : label;
}
