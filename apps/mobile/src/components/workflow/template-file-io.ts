import { Directory, File, Paths } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";
const MAX_BYTES = 1_000_000;
export async function pickTemplateJson() {
  const picked = await File.pickFileAsync({ multipleFiles: false });
  if (picked.canceled) return undefined;
  if (picked.result.size > MAX_BYTES) throw new Error("Template JSON exceeds 1 MB.");
  return picked.result.text();
}
export async function exportTemplateJson(text: string) {
  if (!(await isAvailableAsync())) throw new Error("File sharing is unavailable; use Copy JSON.");
  const dir = new Directory(Paths.cache, "workflow-export-" + Date.now());
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, "workflow-template.json");
  try {
    file.create({ overwrite: false });
    file.write(text);
    await shareAsync(file.uri, { mimeType: "application/json" });
  } finally {
    if (dir.exists) dir.delete();
  }
}
