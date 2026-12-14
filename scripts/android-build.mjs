import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const abisByArch = {
  "arm64-v8a": ["arm64-v8a"],
  universal: ["arm64-v8a", "armeabi-v7a", "x86", "x86_64"],
};
const versionPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?$/i;

export function androidBuildInputs(env) {
  const {
    CODEX_RELAY_ANDROID_VERSION: version,
    CODEX_RELAY_ANDROID_BUILD_NUMBER: buildNumber,
    CODEX_RELAY_RELEASE_CHANNEL: channel,
    CODEX_RELAY_ANDROID_ARCH: arch,
  } = env;

  if (!version || version.length > 100 || versionPattern.exec(version)?.[0] !== version) {
    throw new Error("Android version must be X.Y.Z with optional prerelease and build metadata");
  }
  if (
    !buildNumber ||
    /^[1-9]\d{0,9}$/.exec(buildNumber)?.[0] !== buildNumber ||
    Number(buildNumber) > 2_100_000_000
  ) {
    throw new Error("Android build_number must be an integer from 1 to 2100000000");
  }
  if (!["beta", "stable", "preview"].includes(channel)) {
    throw new Error("Android channel must be beta, stable, or preview");
  }
  if (!Object.hasOwn(abisByArch, arch)) {
    throw new Error("Android arch must be arm64-v8a or universal");
  }

  return { version, buildNumber, arch, expectedAbis: abisByArch[arch] };
}

export function removeReleaseDebugSigning(gradle) {
  const releaseSigning =
    /^([ \t]*release[ \t]*\{[ \t]*\r?\n(?:[ \t]*\/\/[^\n]*\n)*[ \t]*)signingConfig signingConfigs\.debug[ \t]*$/gm;
  if ([...gradle.matchAll(releaseSigning)].length !== 1) {
    throw new Error("Expo Gradle template changed; could not disable release debug signing");
  }
  return gradle.replace(releaseSigning, "$1signingConfig null");
}

export function verifyApkMetadata({ badging, zipEntries, bytes }, input) {
  if (!Number.isSafeInteger(bytes) || bytes < 1) {
    throw new Error(`Invalid APK size ${bytes}`);
  }

  const packageLine = badging.split("\n").find((line) => line.startsWith("package: "));
  if (
    packageLine?.match(/\bname='([^']*)'/)?.[1] !== "com.gronstudio.codexrelay" ||
    packageLine?.match(/\bversionName='([^']*)'/)?.[1] !== input.version ||
    packageLine?.match(/\bversionCode='([^']*)'/)?.[1] !== input.buildNumber
  ) {
    throw new Error("APK package, versionName, or versionCode does not match the build inputs");
  }

  const abis = new Set();
  for (const entry of zipEntries.split("\n")) {
    const abi = /^lib\/([^/]+)\/[^/]+\.so$/.exec(entry)?.[1];
    if (abi) abis.add(abi);
  }
  if (
    abis.size !== input.expectedAbis.length ||
    !input.expectedAbis.every((abi) => abis.has(abi))
  ) {
    throw new Error(
      `APK native ABIs do not match the build inputs: ${[...abis].sort().join(", ")}`,
    );
  }
}

export function normalizeFingerprint(fingerprint) {
  const normalized = fingerprint.replaceAll(":", "").toLowerCase();
  if (/^[0-9a-f]{64}$/.exec(normalized)?.[0] !== normalized) {
    throw new Error("Android signing fingerprint must be a SHA-256 certificate digest");
  }
  return normalized;
}

export function verifySigner(output, expectedFingerprint) {
  const signers = [...output.matchAll(/^Signer #\d+ certificate SHA-256 digest: (\S+)[ \t]*$/gm)];
  if (
    signers.length !== 1 ||
    normalizeFingerprint(signers[0][1]) !== normalizeFingerprint(expectedFingerprint)
  ) {
    throw new Error("APK signer does not match the expected release certificate");
  }
}

function main() {
  const [command, file] = process.argv.slice(2);
  if (command === "validate-fingerprint") {
    normalizeFingerprint(process.env.ANDROID_RELEASE_CERT_SHA256 ?? "");
    return;
  }

  const input = androidBuildInputs(process.env);
  if (command === "validate") return;

  if (command === "prepare-unsigned" && file) {
    writeFileSync(file, removeReleaseDebugSigning(readFileSync(file, "utf8")));
    return;
  }

  if ((command === "verify" || command === "verify-signed") && file) {
    const tools = join(process.env.ANDROID_HOME, "build-tools", "36.0.0");
    const apk = resolve(file);
    const bytes = statSync(apk).size;
    const badging = execFileSync(join(tools, "aapt"), ["dump", "badging", apk], {
      encoding: "utf8",
    });
    const zipEntries = execFileSync("unzip", ["-Z1", apk], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 ** 2,
    });
    verifyApkMetadata({ badging, zipEntries, bytes }, input);
    if (command === "verify-signed") {
      execFileSync(join(tools, "zipalign"), ["-c", "-P", "16", "4", apk], { stdio: "inherit" });
      const output = execFileSync(join(tools, "apksigner"), ["verify", "--print-certs", apk], {
        encoding: "utf8",
      });
      if (process.env.CODEX_RELAY_RELEASE_CHANNEL !== "preview") {
        verifySigner(output, process.env.ANDROID_RELEASE_CERT_SHA256 ?? "");
      }
    }
    console.log(
      `Verified APK ${input.version} (${input.buildNumber}), ${input.expectedAbis.join(", ")}, ${bytes} bytes`,
    );
    return;
  }

  throw new Error("Usage: android-build.mjs validate|prepare-unsigned|verify|verify-signed [file]");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
