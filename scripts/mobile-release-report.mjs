import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mib = 1024 ** 2;

export function comparePackages(packages, previous) {
  return packages.map(({ name, size }) => {
    const suffix = name.match(/(?:-arm64-v8a\.apk|-universal\.apk|\.ipa)$/)?.[0];
    if (!suffix) throw new Error(`Unexpected package ${name}`);
    const baseline = previous.find((asset) => asset.name.endsWith(suffix))?.size;
    const warn = (suffix === "-arm64-v8a.apk" && size > 100 * mib) || size > baseline * 1.1;
    return { name, size, baseline, warn };
  });
}

export function verifyBuildOrder(current, previous) {
  if (!Number.isSafeInteger(Number(previous)) || !(Number(current) > Number(previous))) {
    throw new Error(`Build ${current} must be newer than published build ${previous}`);
  }
}

function main() {
  const api = (endpoint, ...args) =>
    execFileSync("gh", ["api", `repos/${process.env.GITHUB_REPOSITORY}/${endpoint}`, ...args], {
      encoding: "utf8",
    });
  const releases = JSON.parse(api("releases?per_page=100"));
  const last = releases
    .filter(
      (release) =>
        !release.draft &&
        release.assets.some((asset) => asset.name === "build-info.json") &&
        release.assets.some((entry) => entry.name.endsWith("-arm64-v8a.apk")),
    )
    .sort((left, right) => Date.parse(right.published_at) - Date.parse(left.published_at))[0];
  if (last) {
    const info = last.assets.find((asset) => asset.name === "build-info.json");
    const previous = JSON.parse(
      api(`releases/assets/${info.id}`, "--header", "Accept: application/octet-stream"),
    );
    verifyBuildOrder(process.env.BUILD_NUMBER, previous.buildNumber);
  }
  const packages = readdirSync("dist/mobile").map((name) => ({
    name,
    size: statSync(`dist/mobile/${name}`).size,
  }));
  const lines = [
    "### Package sizes (MiB)",
    "",
    `| File | ${last?.tag_name ?? "Previous"} | Current | Change |`,
    "|---|---:|---:|---:|",
  ];
  for (const { name, size, baseline, warn } of comparePackages(packages, last?.assets ?? [])) {
    const change = baseline ? `${((size / baseline - 1) * 100).toFixed(1)}%` : "—";
    lines.push(
      `| ${name} | ${baseline ? (baseline / mib).toFixed(1) : "—"} | ${(size / mib).toFixed(1)} | ${change} |`,
    );
    if (warn) console.log(`::warning::Review ${name} size (${size} bytes, change ${change})`);
  }
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
