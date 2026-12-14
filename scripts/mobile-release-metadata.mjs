import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const stableVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const runIdentifierPattern = /^[1-9]\d*$/;

export function resolveMobileRelease({ channel, appVersion, ref, runNumber }) {
  if (typeof appVersion !== "string" || stableVersionPattern.exec(appVersion)?.[0] !== appVersion) {
    throw new Error("The configured native app version must be X.Y.Z");
  }
  if (typeof runNumber !== "string" || runIdentifierPattern.exec(runNumber)?.[0] !== runNumber) {
    throw new Error("Expected a positive workflow run number");
  }
  const sequence = Number(runNumber) + 62;
  const buildNumber = 10000 + sequence;
  if (buildNumber > 2100000000) throw new Error("Android versionCode exceeds the platform limit");
  let version;
  if (channel === "stable") {
    if (ref !== `refs/tags/v${appVersion}`) {
      throw new Error(`Stable release requires tag v${appVersion} matching Expo config`);
    }
    version = appVersion;
  } else if (channel === "beta") {
    if (ref !== "refs/heads/main") {
      throw new Error("Beta releases must originate from main");
    }
    version = `${appVersion}-beta.${sequence}`;
  } else if (channel === "preview") {
    version = `${appVersion}-preview.${runNumber}`;
  } else {
    throw new Error("Unknown mobile release channel");
  }
  return {
    version,
    build_number: String(buildNumber),
    channel,
  };
}

function main() {
  const config = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const metadata = resolveMobileRelease({
    channel: process.env.RELEASE_CHANNEL,
    appVersion: config.version,
    ref: process.env.GITHUB_REF,
    runNumber: process.env.GITHUB_RUN_NUMBER,
  });
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    Object.entries(metadata)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(""),
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main();
}
