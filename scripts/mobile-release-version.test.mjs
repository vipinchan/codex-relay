import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { isMobileShipRelease, nextMobileShipVersion } from "./mobile-release-version.mjs";
import { splitMixedChangesets } from "./version-packages.mjs";

const mixedReleaseChangeset = {
  id: "mixed-release",
  releases: [
    { name: "codex-relay", type: "patch" },
    { name: "@codex-relay/mobile", type: "patch" },
  ],
  summary: "Ship one feature through both release channels.",
};

test("starts ship numbering from the configured app version", () => {
  assert.equal(nextMobileShipVersion("1.0.0", "1.4.0", "patch"), "1.4.0-ship.1");
});

test("increments ship numbering while the app version stays the same", () => {
  assert.equal(nextMobileShipVersion("1.4.0-ship.1", "1.4.0", "patch"), "1.4.0-ship.2");
});

test("resets ship numbering when the app version changes", () => {
  assert.equal(nextMobileShipVersion("1.4.0-ship.8", "1.5.0", "patch"), "1.5.0-ship.1");
});

test("rejects non-patch mobile changesets before versioning", () => {
  assert.throws(() => nextMobileShipVersion("1.4.0-ship.2", "1.4.0", "minor"), TypeError);
});

test("detects only sequential ship releases", () => {
  assert.equal(isMobileShipRelease("1.0.0", "1.4.0-ship.1"), true);
  assert.equal(isMobileShipRelease("1.4.0-ship.1", "1.4.0-ship.2"), true);
  assert.equal(isMobileShipRelease("1.4.0-ship.8", "1.5.0-ship.1"), true);
  assert.equal(isMobileShipRelease("1.4.0-ship.1", "1.4.0-ship.3"), false);
  assert.equal(isMobileShipRelease("1.4.0-ship.1", "1.4.1"), false);
});

test("keeps the mobile release when preparing a mixed npm changeset", () => {
  // Given a changeset shared by the npm and mobile release channels
  const ignoredPackages = ["@codex-relay/mobile", "react-native-direct-fetch"];

  // When the changeset is scoped to the npm release branch
  const scopedChangesets = splitMixedChangesets([mixedReleaseChangeset], ignoredPackages);

  // Then npm is selected and the mobile release remains pending
  assert.deepEqual(scopedChangesets, [
    {
      id: "mixed-release",
      originalReleases: mixedReleaseChangeset.releases,
      remainingReleases: [{ name: "@codex-relay/mobile", type: "patch" }],
      selectedReleases: [{ name: "codex-relay", type: "patch" }],
      summary: mixedReleaseChangeset.summary,
    },
  ]);
});

test("keeps the npm release when preparing a mixed mobile changeset", () => {
  // Given a changeset shared by the npm and mobile release channels
  const ignoredPackages = ["codex-relay", "react-native-direct-fetch"];

  // When the changeset is scoped to the mobile release branch
  const scopedChangesets = splitMixedChangesets([mixedReleaseChangeset], ignoredPackages);

  // Then mobile is selected and the npm release remains pending
  assert.deepEqual(scopedChangesets, [
    {
      id: "mixed-release",
      originalReleases: mixedReleaseChangeset.releases,
      remainingReleases: [{ name: "codex-relay", type: "patch" }],
      selectedReleases: [{ name: "@codex-relay/mobile", type: "patch" }],
      summary: mixedReleaseChangeset.summary,
    },
  ]);
});

test("keeps version commands but only automates the npm release branch", () => {
  const releaseConfig = JSON.parse(
    readFileSync(new URL("../.changeset/config.json", import.meta.url), "utf8"),
  );
  const workspacePackage = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  const releaseWorkflow = readFileSync(
    new URL("../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );

  assert.deepEqual(releaseConfig.ignore, []);
  assert.equal(
    workspacePackage.scripts["version-packages:npm"],
    "node scripts/version-packages.mjs npm",
  );
  assert.equal(
    workspacePackage.scripts["version-packages:mobile"],
    "node scripts/version-packages.mjs mobile",
  );
  assert.match(releaseWorkflow, /changeset-release\/npm-main/);
  assert.doesNotMatch(releaseWorkflow, /changeset-release\/mobile-main/);
  assert.doesNotMatch(releaseWorkflow, /changesets\/action/);
});

test("main package releases cannot automatically deploy mobile OTA", () => {
  const releaseWorkflow = readFileSync(
    new URL("../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(releaseWorkflow, /hot-updater deploy|HOT_UPDATER_PRIVATE_KEY/);
  assert.doesNotMatch(releaseWorkflow, /detect-mobile-patch-release/);
});

test("prepares the production iOS App Store configuration", () => {
  const easConfig = JSON.parse(
    readFileSync(new URL("../apps/mobile/eas.json", import.meta.url), "utf8"),
  );

  assert.equal(easConfig.build.production.distribution, "store");
  assert.equal(easConfig.build.production.autoIncrement, true);
  assert.equal(easConfig.build.production.ios.buildConfiguration, "Release");
  assert.equal(easConfig.submit.production.ios.ascAppId, "6764463488");
});

test("native package publication does not also deploy an OTA bundle", () => {
  const releaseWorkflow = readFileSync(
    new URL("../.github/workflows/mobile-release.yml", import.meta.url),
    "utf8",
  );

  assert.match(releaseWorkflow, /node scripts\/publish-mobile\.mjs/);
  assert.doesNotMatch(releaseWorkflow, /hot-updater deploy|HOT_UPDATER_PRIVATE_KEY/);
});

test("only the release caller forwards the Android environment secrets", () => {
  const workflow = (name) =>
    readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), "utf8");
  const release = workflow("mobile-release");
  const android = workflow("build-android");
  const preview = workflow("mobile-build");
  for (const suffix of [
    "KEYSTORE_BASE64",
    "KEY_ALIAS",
    "KEY_PASSWORD",
    "STORE_PASSWORD",
    "CERT_SHA256",
  ]) {
    const key = `ANDROID_RELEASE_${suffix}`;
    assert.ok(release.includes(`${key}: \${{ secrets.${key} }}`), key);
    assert.ok(android.split("permissions:")[0].includes(`${key}:`), key);
    assert.ok(!preview.includes(key));
  }
  assert.doesNotMatch(preview + release, /secrets: inherit/);
});

test("ordinary pushes cannot build native packages or publish releases", () => {
  for (const name of ["mobile-build", "mobile-release", "release", "build-ios", "build-android"]) {
    const workflow = readFileSync(
      new URL(`../.github/workflows/${name}.yml`, import.meta.url),
      "utf8",
    );
    const triggers = workflow.split("permissions:")[0];
    assert.doesNotMatch(triggers, /branches:/);
    if (name === "mobile-build") assert.match(triggers, /types: \[labeled\]/);
    else assert.doesNotMatch(triggers, /pull_request:/);
    if (name !== "mobile-release") assert.doesNotMatch(triggers, /push:/);
    if (name.startsWith("build-")) assert.doesNotMatch(workflow, /contents: write|gh release/);
  }
});
