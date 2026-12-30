const MAX_BYTES = 1_000_000;
export async function pickTemplateJson(): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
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
        if (file.size > MAX_BYTES) {
          reject(new Error("Template JSON exceeds 1 MB."));
          return;
        }
        void file.text().then(resolve, reject);
      },
      { once: true },
    );
    input.click();
  });
}
export async function exportTemplateJson(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "workflow-template.json";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
