import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm, access } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

test("Mac workspace copies native Expo module sources without copying generated app projects", async () => {
  const script = await readFile(new URL("./prepare-workspace.mjs", import.meta.url), "utf8");
  const flags = [...script.matchAll(/"(--exclude=[^"]+)"/g)].map((match) => match[1]);
  const temp = await mkdtemp(path.join(tmpdir(), "relay-mac-copy-test-"));
  try {
    const source = path.join(temp, "src");
    const dest = path.join(temp, "dst");
    for (const name of [
      "ios/generated.txt",
      "android/generated.txt",
      "modules/pdf/ios/Pdf.swift",
      "modules/pdf/android/Pdf.kt",
    ]) {
      const file = path.join(source, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, name);
    }
    await mkdir(dest);
    execFileSync("rsync", ["-a", ...flags, source + "/", dest + "/"]);
    assert.equal(
      await readFile(path.join(dest, "modules/pdf/ios/Pdf.swift"), "utf8"),
      "modules/pdf/ios/Pdf.swift",
    );
    assert.equal(
      await readFile(path.join(dest, "modules/pdf/android/Pdf.kt"), "utf8"),
      "modules/pdf/android/Pdf.kt",
    );
    await assert.rejects(access(path.join(dest, "ios/generated.txt")));
    await assert.rejects(access(path.join(dest, "android/generated.txt")));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
