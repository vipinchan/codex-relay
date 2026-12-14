import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { resolveMobileRelease } from "./mobile-release-metadata.mjs";

test("CLI validation still runs through a symlinked checkout", (context) => {
  const root = mkdtempSync(join(tmpdir(), "mobile-cli-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  symlinkSync(new URL(".", import.meta.url), join(root, "scripts"), "junction");
  for (const script of ["android-build", "mobile-release-metadata", "mobile-release-report"]) {
    const result = spawnSync(process.execPath, [join(root, "scripts", `${script}.mjs`)], {
      cwd: root,
      env: { PATH: root },
    });
    assert.equal(result.status, 1, `${script} should fail without inputs`);
  }
});

test("both platforms continue after beta 62 and keep their version on retry", () => {
  const input = {
    channel: "beta",
    appVersion: "1.5.0",
    ref: "refs/heads/main",
    runNumber: "1",
    runAttempt: "1",
  };
  assert.deepEqual(resolveMobileRelease(input), {
    version: "1.5.0-beta.63",
    build_number: "10063",
    channel: "beta",
  });
  assert.deepEqual(
    resolveMobileRelease(input),
    resolveMobileRelease({ ...input, runAttempt: "2" }),
  );
  assert.equal(resolveMobileRelease({ ...input, runNumber: "2" }).build_number, "10064");
  assert.equal(resolveMobileRelease({ ...input, channel: "preview" }).version, "1.5.0-preview.1");
  assert.throws(() => resolveMobileRelease({ ...input, ref: "refs/heads/feat/test" }));
});

test("stable releases require an exact stable tag matching the native version", () => {
  const input = { channel: "stable", appVersion: "1.5.0", ref: "refs/tags/v1.5.0", runNumber: "2" };
  assert.deepEqual(resolveMobileRelease(input), {
    version: "1.5.0",
    build_number: "10064",
    channel: "stable",
  });
  for (const ref of [
    "refs/heads/main",
    "refs/tags/v1.5.1",
    "refs/tags/v1.5.0-beta.1",
    "refs/tags/v01.5.0",
    "refs/tags/v1.5.0\n",
  ]) {
    assert.throws(() => resolveMobileRelease({ ...input, ref }));
  }
});

test("reject invalid channels, app versions, and beta run identifiers", () => {
  const input = {
    channel: "beta",
    appVersion: "1.5.0",
    ref: "refs/heads/main",
    runNumber: "42",
    runAttempt: "1",
  };
  for (const appVersion of ["1.5.0-beta.1", "01.5.0", "1.5", "1.5.0\n"]) {
    assert.throws(() => resolveMobileRelease({ ...input, appVersion }));
  }
  for (const value of ["", undefined, "0", "01", "1\n", "1; echo invalid"]) {
    assert.throws(() => resolveMobileRelease({ ...input, runNumber: value }));
  }
  assert.throws(() => resolveMobileRelease({ ...input, channel: "production" }));
  assert.throws(() => resolveMobileRelease({ ...input, runNumber: "2100000000" }));
});
