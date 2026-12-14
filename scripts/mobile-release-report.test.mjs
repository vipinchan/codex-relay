import assert from "node:assert/strict";
import test from "node:test";
import { comparePackages, verifyBuildOrder } from "./mobile-release-report.mjs";

test("older workflow retries cannot regress the installed build", () => {
  assert.throws(() => verifyBuildOrder("10062", "10063"));
  assert.throws(() => verifyBuildOrder("10063", "10063"));
  assert.throws(() => verifyBuildOrder("10064", undefined));
  assert.doesNotThrow(() => verifyBuildOrder("10064", "10063"));
});

const previous = [
  { name: "CodexRelay-1.5.0.ipa", size: 100 },
  { name: "CodexRelay-1.5.0-universal.apk", size: 300 },
  { name: "CodexRelay-1.5.0-arm64-v8a.apk", size: 200 },
];

test("compare like packages, warning only above ten percent", () => {
  const rows = comparePackages(
    [
      { name: "CodexRelay-1.6.0.ipa", size: 110 },
      { name: "CodexRelay-1.6.0-arm64-v8a.apk", size: 221 },
    ],
    previous,
  );
  assert.deepEqual(
    rows.map(({ baseline, warn }) => [baseline, warn]),
    [
      [100, false],
      [200, true],
    ],
  );
});

test("first ARM64 package gets an absolute size warning without a universal comparison", () => {
  const [row] = comparePackages(
    [{ name: "CodexRelay-1.6.0-arm64-v8a.apk", size: 101 * 1024 ** 2 }],
    previous.slice(0, 2),
  );
  assert.equal(row.baseline, undefined);
  assert.equal(row.warn, true);
});
