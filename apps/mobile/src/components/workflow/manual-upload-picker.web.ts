import { fromByteArray } from "base64-js";
import { WORKFLOW_MANUAL_UPLOAD_FILE_MAX_BYTES } from "codex-relay/api-schema";
export async function pickManualUpload(
  path: string,
): Promise<{ path: string; base64: string } | undefined> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.style.display = "none";
    document.body.append(input);
    input.addEventListener(
      "cancel",
      () => {
        input.remove();
        resolve(undefined);
      },
      { once: true },
    );
    input.addEventListener(
      "change",
      () => {
        const file = input.files?.[0];
        input.remove();
        if (!file) {
          resolve(undefined);
          return;
        }
        if (file.size > WORKFLOW_MANUAL_UPLOAD_FILE_MAX_BYTES) {
          reject(new Error("File exceeds 4 MiB upload limit."));
          return;
        }
        void file
          .arrayBuffer()
          .then((bytes) => resolve({ path, base64: fromByteArray(new Uint8Array(bytes)) }), reject);
      },
      { once: true },
    );
    input.click();
  });
}
