import assert from "node:assert/strict";
import test from "node:test";

import {
  androidBuildInputs,
  normalizeFingerprint,
  removeReleaseDebugSigning,
  verifyApkMetadata,
  verifySigner,
} from "./android-build.mjs";

const env = {
  CODEX_RELAY_ANDROID_VERSION: "1.5.0-beta.62.1",
  CODEX_RELAY_ANDROID_BUILD_NUMBER: "621",
  CODEX_RELAY_RELEASE_CHANNEL: "beta",
  CODEX_RELAY_ANDROID_ARCH: "arm64-v8a",
};
const input = androidBuildInputs(env);
const apk = {
  badging:
    "package: name='com.gronstudio.codexrelay' versionCode='621' versionName='1.5.0-beta.62.1'",
  zipEntries: "lib/arm64-v8a/libreactnative.so\nlib/arm64-v8a/libhermes.so\n",
  bytes: 50 * 1024 ** 2,
};

test("accepts supported inputs and rejects invalid version, build number, channel, and arch", () => {
  for (const channel of ["preview", "beta", "stable"]) {
    for (const arch of ["arm64-v8a", "universal"]) {
      assert.equal(
        androidBuildInputs({
          ...env,
          CODEX_RELAY_RELEASE_CHANNEL: channel,
          CODEX_RELAY_ANDROID_ARCH: arch,
        }).arch,
        arch,
      );
    }
  }
  for (const [key, value] of [
    ["CODEX_RELAY_ANDROID_VERSION", "1.5.0\nextra"],
    ["CODEX_RELAY_ANDROID_VERSION", "../1.5.0"],
    ["CODEX_RELAY_ANDROID_BUILD_NUMBER", "0"],
    ["CODEX_RELAY_ANDROID_BUILD_NUMBER", "0621"],
    ["CODEX_RELAY_ANDROID_BUILD_NUMBER", "2100000001"],
    ["CODEX_RELAY_RELEASE_CHANNEL", "production"],
    ["CODEX_RELAY_ANDROID_ARCH", "toString"],
  ]) {
    assert.throws(() => androidBuildInputs({ ...env, [key]: value }));
  }
});

test("disables only release signing and rejects an unexpected Expo template", () => {
  const gradle = [
    "        debug {",
    "            signingConfig signingConfigs.debug",
    "        }",
    "        release {",
    "            // Expo release signing",
    "            signingConfig signingConfigs.debug",
    "        }",
  ].join("\n");
  const unsigned = removeReleaseDebugSigning(gradle);
  assert.match(unsigned, /debug \{\s+signingConfig signingConfigs.debug/);
  assert.match(unsigned, /release \{[^}]+signingConfig null/);
  assert.throws(() => removeReleaseDebugSigning(unsigned), /template changed/);
});

test("verifies package, version, size, and exact native ABIs", () => {
  assert.doesNotThrow(() => verifyApkMetadata(apk, input));
  assert.throws(
    () => verifyApkMetadata({ ...apk, badging: apk.badging.replace("621", "622") }, input),
    /versionCode/,
  );
  assert.throws(
    () => verifyApkMetadata({ ...apk, badging: apk.badging.replace("62.1", "62.2") }, input),
    /versionName/,
  );
  assert.throws(() => verifyApkMetadata({ ...apk, bytes: 0 }, input), /size/);
  const universal = androidBuildInputs({ ...env, CODEX_RELAY_ANDROID_ARCH: "universal" });
  const allAbis = universal.expectedAbis.map((abi) => "lib/" + abi + "/libhermes.so").join("\n");
  assert.doesNotThrow(() => verifyApkMetadata({ ...apk, zipEntries: allAbis }, universal));
  assert.throws(() => verifyApkMetadata(apk, universal), /ABIs/);
  assert.throws(() => verifyApkMetadata({ ...apk, zipEntries: allAbis }, input), /ABIs/);
});

test("requires exactly one matching SHA-256 release signer", () => {
  const colonSeparated = Array(32).fill("AB").join(":");
  const digest = normalizeFingerprint(colonSeparated);
  const signer = "Signer #1 certificate SHA-256 digest: " + digest + "\n";
  assert.doesNotThrow(() => verifySigner(signer, colonSeparated));
  assert.throws(() => verifySigner(signer.replace("#1", "#2") + signer, colonSeparated), /signer/);
  assert.throws(() => verifySigner(signer, "12".repeat(32)), /signer/);
  assert.throws(() => normalizeFingerprint("123"), /SHA-256/);
});
