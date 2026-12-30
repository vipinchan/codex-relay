import { File } from "expo-file-system";
import { WORKFLOW_MANUAL_UPLOAD_FILE_MAX_BYTES } from "codex-relay/api-schema";
export async function pickManualUpload(path?: string) {
  const picked = await File.pickFileAsync({ multipleFiles: false });
  if (picked.canceled) return undefined;
  const file = picked.result;
  if (file.size > WORKFLOW_MANUAL_UPLOAD_FILE_MAX_BYTES)
    throw new Error("File exceeds 4 MiB upload limit.");
  const base64 = await file.base64();
  if (base64.length > Math.ceil(WORKFLOW_MANUAL_UPLOAD_FILE_MAX_BYTES / 3) * 4)
    throw new Error("File exceeds 4 MiB upload limit.");
  return { path: path ?? file.name, base64 };
}
