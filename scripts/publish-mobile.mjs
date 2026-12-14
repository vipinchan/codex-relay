import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  createReadStream,
  existsSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const sumsName = "SHA256SUMS.txt";
const infoName = "build-info.json";
const shaPattern = /^[a-f0-9]{40}$/i;
const stableVersion = "(?:0|[1-9]\\d*)(?:\\.(?:0|[1-9]\\d*)){2}";
const versionPatterns = {
  stable: new RegExp(`^${stableVersion}$`),
  beta: new RegExp(`^${stableVersion}-beta(?:\\.[1-9]\\d*){1,2}$`),
};

function releaseConfig(env) {
  const {
    GH_TOKEN,
    GITHUB_REPOSITORY: repository,
    GITHUB_SHA: sha,
    GITHUB_RUN_ID: runId,
    RELEASE_VERSION: version,
    BUILD_NUMBER: buildNumber,
    CHANNEL: channel,
    INCLUDE_UNIVERSAL: includeUniversal,
  } = env;
  if (!GH_TOKEN?.trim()) throw new Error("GH_TOKEN is required");
  if (
    !/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repository ?? "") ||
    [".", ".."].includes(repository.split("/")[1])
  ) {
    throw new Error("GITHUB_REPOSITORY must be owner/repo");
  }
  if (!shaPattern.test(sha ?? "")) throw new Error("GITHUB_SHA must be a full commit SHA");
  for (const [name, value] of [
    ["GITHUB_RUN_ID", runId],
    ["BUILD_NUMBER", buildNumber],
  ]) {
    if (!/^[1-9]\d*$/.test(value ?? "")) throw new Error(`${name} must be a positive integer`);
  }
  if (channel !== "beta" && channel !== "stable") throw new Error("CHANNEL must be beta or stable");
  if (!versionPatterns[channel].test(version ?? "")) {
    throw new Error(`RELEASE_VERSION is invalid for CHANNEL=${channel}`);
  }
  if (includeUniversal !== "true" && includeUniversal !== "false") {
    throw new Error("INCLUDE_UNIVERSAL must be true or false");
  }

  const tag = `v${version}`;
  const prefix = `CodexRelay-${version}`;
  const names = [`${prefix}.ipa`, `${prefix}-arm64-v8a.apk`];
  if (includeUniversal === "true") names.push(`${prefix}-universal.apk`);
  return {
    repository,
    sha: sha.toLowerCase(),
    runId,
    version,
    buildNumber,
    channel,
    tag,
    names,
    prerelease: channel === "beta",
  };
}

function runCommand(command, args, { env, input, outputPath }) {
  const output = outputPath ? openSync(outputPath, "w") : undefined;
  try {
    const result = spawnSync(command, args, {
      env,
      input,
      encoding: "utf8",
      stdio: ["pipe", output ?? "pipe", "pipe"],
      timeout: 600_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (result.status !== 0) {
      const stderr = result.stderr?.trim() ?? "";
      const detail =
        stderr || result.error?.message || `exit status ${result.status ?? result.signal}`;
      const message = env.GH_TOKEN ? detail.replaceAll(env.GH_TOKEN, "[redacted]") : detail;
      const httpStatus =
        command === "gh" ? Number(stderr.match(/\(HTTP (\d{3})\)/)?.[1]) : undefined;
      throw Object.assign(new Error(`${command}: ${message}`), { httpStatus });
    }
    return result.stdout ?? "";
  } finally {
    if (output !== undefined) closeSync(output);
  }
}

async function fileDigest(path) {
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    size += chunk.length;
  }
  return { size, sha256: hash.digest("hex") };
}

function writeMetadata(path, contents) {
  try {
    writeFileSync(path, contents, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (!lstatSync(path).isFile() || !readFileSync(path).equals(Buffer.from(contents))) {
      throw new Error(`Existing local metadata differs: ${path}`);
    }
  }
}

async function prepareAssets(cwd, config) {
  const dir = join(cwd, "dist/mobile");
  const { names, repository, sha, runId, version, buildNumber, channel, tag } = config;
  const entries = readdirSync(dir, { withFileTypes: true });
  const allowed = new Set([...names, infoName, sumsName]);
  for (const entry of entries) {
    if (!allowed.has(entry.name) || !entry.isFile()) {
      throw new Error(`Unexpected entry in dist/mobile: ${entry.name}`);
    }
  }
  const packages = [];
  for (const name of names) {
    if (!entries.some((entry) => entry.name === name)) throw new Error(`Missing package: ${name}`);
    const digest = await fileDigest(join(dir, name));
    if (digest.size === 0) throw new Error(`Empty package: ${name}`);
    packages.push({ name, ...digest });
  }

  const infoPath = join(dir, infoName);
  writeMetadata(
    infoPath,
    `${JSON.stringify({ repository, sha, runId, version, buildNumber, channel, tag, packages }, null, 2)}\n`,
  );
  const checksummed = [...packages, { name: infoName, ...(await fileDigest(infoPath)) }];
  const sumsPath = join(dir, sumsName);
  writeMetadata(sumsPath, checksummed.map(({ name, sha256 }) => `${sha256}  ${name}\n`).join(""));
  return [...checksummed, { name: sumsName, ...(await fileDigest(sumsPath)) }].map((asset) => ({
    ...asset,
    path: join(dir, asset.name),
  }));
}

function findChangelogEntry(cwd, version) {
  const path = join(cwd, "apps/mobile/CHANGELOG.md");
  if (!existsSync(path)) return "";
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const start = lines.indexOf(`## ${version}`);
  if (start === -1) return "";
  const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  return lines
    .slice(start + 1, end === -1 ? undefined : end)
    .join("\n")
    .trim();
}

function releaseNotes(cwd, config, marker, downloadUrl) {
  const { repository, sha, runId, version, buildNumber, channel, names } = config;
  const changelog = findChangelogEntry(cwd, version);
  return [
    marker,
    "",
    `# Codex Relay Mobile ${version}`,
    "",
    `- Channel: ${channel}`,
    `- Commit: ${sha}`,
    `- Native app version: ${version.split("-")[0]}`,
    `- Build: ${buildNumber} · [Workflow run](https://github.com/${repository}/actions/runs/${runId})`,
    ...(changelog ? ["", changelog] : []),
    "",
    "## iOS",
    "",
    `- [Download the IPA](${downloadUrl(names[0])})`,
    `- [Mobile release and installation guide](https://github.com/${repository}/blob/${sha}/docs/mobile-releases.md)`,
    "",
    "Install the ad-hoc signed IPA using a compatible sideloading installer.",
    "This workflow does not submit to the App Store or deploy OTA updates.",
    "",
    "## Android",
    "",
    `- [Download the ARM64 APK](${downloadUrl(names[1])})`,
    "Earlier debug-signed installations may reject this release. Preserve your existing installation and pairing details before migrating.",
    ...(names[2] ? [`- [Download the universal APK](${downloadUrl(names[2])})`] : []),
    "",
    `[SHA-256 checksums](${downloadUrl(sumsName)}) · [Build information](${downloadUrl(infoName)})`,
    "",
  ].join("\n");
}

function jsonLines(output) {
  return output
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export async function publishMobile({
  cwd = process.cwd(),
  env = process.env,
  run = runCommand,
  wait = setTimeout,
} = {}) {
  const config = releaseConfig(env);
  const { repository, sha, runId, version, tag, prerelease } = config;
  const endpoint = `repos/${repository}`;
  const releases = `${endpoint}/releases`;
  const web = `https://github.com/${repository}`;
  const releaseUrl = `${web}/releases/tag/${tag}`;
  const downloadUrl = (name) => `${web}/releases/download/${tag}/${encodeURIComponent(name)}`;
  const marker = `<!-- mobile-publish run=${runId} sha=${sha} -->`;
  const ghEnv = { ...env, GH_DEBUG: "", GH_PROMPT_DISABLED: "1" };
  const gh = (path, args = [], options = {}) =>
    run("gh", ["api", path, "--hostname", "github.com", ...args], { env: ghEnv, ...options });
  const get = (path) => JSON.parse(gh(path));
  const write = (path, method, value) =>
    JSON.parse(
      gh(path, ["--method", method, "--header", "Content-Type: application/json", "--input", "-"], {
        input: JSON.stringify(value),
      }),
    );

  function currentDraft() {
    const matches = jsonLines(
      gh(releases, ["--paginate", "--jq", `.[] | select(.tag_name == ${JSON.stringify(tag)})`]),
    );
    if (matches.some((release) => release.draft !== true))
      throw new Error(`Release ${tag} is already published`);
    if (matches.length > 1) throw new Error(`Multiple drafts already exist for ${tag}`);
    const draft = matches[0];
    if (draft && (draft.body?.split("\n")[0] !== marker || draft.prerelease !== prerelease)) {
      throw new Error(`Draft ${tag} is not owned by this run at ${sha} for the requested channel`);
    }
    if (draft && (!Number.isSafeInteger(draft.id) || draft.id <= 0))
      throw new Error(`Invalid draft ID for ${tag}`);
    return draft;
  }

  function verifyTag(required) {
    let ref;
    try {
      ref = get(`${endpoint}/git/ref/tags/${tag}`);
    } catch (error) {
      if (error.httpStatus !== 404) throw error;
      if (required)
        throw new Error(`${prerelease ? "Beta" : "Stable"} release requires existing tag ${tag}`);
      return false;
    }
    if (ref.ref !== `refs/tags/${tag}`)
      throw new Error(`GitHub returned an unexpected ref for tag ${tag}`);
    let target = ref.object;
    const seen = new Set();
    while (target?.type === "tag" && shaPattern.test(target.sha) && !seen.has(target.sha)) {
      seen.add(target.sha);
      target = get(`${endpoint}/git/tags/${target.sha}`).object;
    }
    if (target?.type !== "commit" || target.sha?.toLowerCase() !== sha) {
      throw new Error(
        `Tag ${tag} points to ${target?.sha ?? "an invalid target"}, expected commit ${sha}`,
      );
    }
    return true;
  }

  const assets = await prepareAssets(cwd, config);
  if (get(endpoint).private !== false)
    throw new Error("Anonymous verification requires a public repository");
  let draft = currentDraft();
  verifyTag(!prerelease);

  if (!draft) {
    let created;
    let createError;
    try {
      created = write(releases, "POST", {
        tag_name: tag,
        target_commitish: sha,
        name: `Codex Relay Mobile ${tag}`,
        body: releaseNotes(cwd, config, marker, downloadUrl),
        draft: true,
        prerelease,
        make_latest: "false",
      });
    } catch (error) {
      createError = error;
    }
    for (const delay of [0, 1000, 2000, 4000, 8000]) {
      if (delay) await wait(delay);
      draft = currentDraft();
      if (draft) break;
    }
    if (!draft || (created && created.id !== draft.id)) {
      throw createError ?? new Error(`Could not confirm the draft for ${tag}`);
    }
  }

  if (!verifyTag(!prerelease)) {
    try {
      write(`${endpoint}/git/refs`, "POST", { ref: `refs/tags/${tag}`, sha });
    } catch (error) {
      if (!verifyTag(false)) throw error;
    }
    verifyTag(true);
  }

  const draftPath = `${releases}/${draft.id}`;
  const expected = new Map(assets.map((asset) => [asset.name, asset]));
  function uploadedAssets() {
    const result = new Map();
    for (const remote of jsonLines(gh(`${draftPath}/assets`, ["--paginate", "--jq", ".[]"]))) {
      const local = expected.get(remote.name);
      if (!local || result.has(remote.name))
        throw new Error(`Unexpected draft asset: ${remote.name}`);
      if (
        remote.state !== "uploaded" ||
        remote.size !== local.size ||
        (remote.digest && remote.digest !== `sha256:${local.sha256}`) ||
        !Number.isSafeInteger(remote.id) ||
        remote.id <= 0
      ) {
        throw new Error(`Existing asset cannot be reused: ${remote.name}`);
      }
      result.set(remote.name, remote.id);
    }
    return result;
  }

  let uploaded = uploadedAssets();
  for (const asset of assets) {
    if (uploaded.has(asset.name)) continue;
    const uploadUrl = `https://uploads.github.com/${draftPath}/assets?name=${encodeURIComponent(asset.name)}`;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        gh(uploadUrl, [
          "--method",
          "POST",
          "--header",
          "Content-Type: application/octet-stream",
          "--input",
          asset.path,
          "--silent",
        ]);
        break;
      } catch (error) {
        uploaded = uploadedAssets();
        if (uploaded.has(asset.name)) break;
        const status = error.httpStatus;
        const retryable = !status || status === 408 || status === 429 || status >= 500;
        if (attempt === 3 || !retryable)
          throw new Error(`Upload failed for ${asset.name}: ${error.message}`);
        await wait(attempt * 1_000);
      }
    }
  }

  uploaded = uploadedAssets();
  const downloadDir = mkdtempSync(join(tmpdir(), "codex-relay-publish-"));
  let published = false;
  try {
    for (const asset of assets) {
      const id = uploaded.get(asset.name);
      if (!id) throw new Error(`Missing draft asset: ${asset.name}`);
      const outputPath = join(downloadDir, asset.name);
      gh(`${releases}/assets/${id}`, ["--header", "Accept: application/octet-stream"], {
        outputPath,
      });
      const downloaded = await fileDigest(outputPath);
      if (downloaded.sha256 !== asset.sha256 || downloaded.size !== asset.size) {
        throw new Error(`Draft verification failed for ${asset.name}`);
      }
    }

    if (currentDraft()?.id !== draft.id)
      throw new Error(`Draft ${tag} changed during verification`);
    const latestAssets = uploadedAssets();
    if (assets.some(({ name }) => latestAssets.get(name) !== uploaded.get(name))) {
      throw new Error(`Draft assets for ${tag} changed during verification`);
    }
    verifyTag(true);
    let release;
    try {
      release = write(draftPath, "PATCH", {
        draft: false,
        make_latest: prerelease ? "false" : "true",
      });
    } catch (error) {
      release = get(draftPath);
      if (release.draft !== false) throw error;
    }
    published = release.draft === false;
    if (
      !published ||
      release.id !== draft.id ||
      release.tag_name !== tag ||
      release.prerelease !== prerelease
    ) {
      throw new Error(`GitHub did not confirm publication for ${tag}`);
    }
    verifyTag(true);

    const anonymousEnv = { ...env };
    for (const key of [
      "GH_TOKEN",
      "GITHUB_TOKEN",
      "GH_ENTERPRISE_TOKEN",
      "GITHUB_ENTERPRISE_TOKEN",
    ]) {
      delete anonymousEnv[key];
    }
    for (const asset of assets) {
      const outputPath = join(downloadDir, asset.name);
      rmSync(outputPath);
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          run(
            "curl",
            [
              "-q",
              "--fail",
              "--silent",
              "--show-error",
              "--location",
              "--proto",
              "=https",
              "--proto-redir",
              "=https",
              "--connect-timeout",
              "20",
              "--max-time",
              "600",
              "--output",
              outputPath,
              "--",
              downloadUrl(asset.name),
            ],
            { env: anonymousEnv },
          );
          break;
        } catch (error) {
          if (attempt === 3)
            throw new Error(`Anonymous download failed for ${asset.name}: ${error.message}`);
          await wait(attempt * 1_000);
        }
      }
      const downloaded = await fileDigest(outputPath);
      if (downloaded.sha256 !== asset.sha256 || downloaded.size !== asset.size) {
        throw new Error(`Anonymous verification failed for ${asset.name}`);
      }
    }

    const summary = [
      `## Codex Relay Mobile ${version}`,
      "",
      `[GitHub Release](${releaseUrl}) · Commit \`${sha}\``,
      "",
      "Anonymous downloads verified:",
      "",
      ...assets.map(
        ({ name, sha256, size }) =>
          `- [${name}](${downloadUrl(name)}) · ${size} bytes · \`${sha256}\``,
      ),
      "",
    ].join("\n");
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    return summary;
  } catch (error) {
    if (published)
      throw new Error(`Release is already published at ${releaseUrl}. ${error.message}`, {
        cause: error,
      });
    throw error;
  } finally {
    rmSync(downloadDir, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  fileURLToPath(import.meta.url) === realpathSync(process.argv[1])
) {
  try {
    console.log(await publishMobile());
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
