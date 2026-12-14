import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { publishMobile } from "./publish-mobile.mjs";

const sha = "a".repeat(40);
const otherSha = "b".repeat(40);

function httpError(status) {
  return Object.assign(new Error(`HTTP ${status}`), { httpStatus: status });
}

function fixture(t, options = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "publish-mobile-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, "dist/mobile");
  mkdirSync(dir, { recursive: true });
  const env = {
    GH_TOKEN: "fake-token",
    GITHUB_REPOSITORY: "owner/repo",
    GITHUB_SHA: sha,
    GITHUB_RUN_ID: "1234",
    RELEASE_VERSION: "1.5.0-beta.63",
    BUILD_NUMBER: "62",
    CHANNEL: "beta",
    INCLUDE_UNIVERSAL: "false",
    GITHUB_STEP_SUMMARY: join(cwd, "summary.md"),
    ...options.env,
  };
  const tag = `v${env.RELEASE_VERSION}`;
  const prefix = `CodexRelay-${env.RELEASE_VERSION}`;
  const ipa = `${prefix}.ipa`;
  const apk = `${prefix}-arm64-v8a.apk`;
  const universal = `${prefix}-universal.apk`;
  const packages = env.INCLUDE_UNIVERSAL === "true" ? [ipa, apk, universal] : [ipa, apk];
  for (const name of packages) writeFileSync(join(dir, name), `fixture for ${name}`);

  let ref = options.ref;
  const releases = [];
  const assets = new Map();
  const calls = [];
  const events = [];

  function store(name, contents, state = "uploaded") {
    assets.set(name, { name, contents, state, size: contents.length, id: assets.size + 1 });
  }

  function run(command, args, config) {
    calls.push({ command, args });
    if (command === "curl") {
      assert.equal(config.env.GH_TOKEN, undefined);
      assert.equal(config.env.GITHUB_TOKEN, undefined);
      assert.equal(releases[0].draft, false);
      assert.equal(args[0], "-q");
      const url = args.at(-1);
      const name = decodeURIComponent(url.split("/").at(-1));
      assert.equal(url, `https://github.com/owner/repo/releases/download/${tag}/${name}`);
      events.push(`public:${name}`);
      writeFileSync(
        args[args.indexOf("--output") + 1],
        options.badPublic === name ? "bad" : assets.get(name).contents,
      );
      return "";
    }

    assert.equal(command, "gh");
    assert.equal(config.env.GH_TOKEN, "fake-token");
    assert.equal(args[0], "api");
    const endpoint = args[1].replace(/^https:\/\/uploads\.github\.com\//, "");
    const method = args.includes("--method") ? args[args.indexOf("--method") + 1] : "GET";
    const route = endpoint.replace(/^repos\/owner\/repo/, "");
    const json = (value) => JSON.stringify(value);
    const lines = (values) => values.map(json).join("\n");

    if (route === "") return json({ private: false });
    if (route === `/git/ref/tags/${tag}`) {
      if (options.tagError) throw httpError(options.tagError);
      if (!ref) throw httpError(404);
      if (options.moveTag && events.includes(`draft:${options.moveTag}`)) {
        ref = { type: "commit", sha: otherSha };
      }
      return json({ ref: `refs/tags/${tag}`, object: ref });
    }
    if (route === `/git/tags/${otherSha}`) return json({ object: { type: "commit", sha } });
    if (route === "/git/refs" && method === "POST") {
      const body = JSON.parse(config.input);
      assert.deepEqual(body, { ref: `refs/tags/${tag}`, sha });
      ref = { type: "commit", sha };
      events.push("tag");
      return json({ object: ref });
    }
    if (route === "/releases" && method === "GET") {
      if (releases.length && options.delayedReads > 0) {
        options.delayedReads -= 1;
        return "";
      }
      return lines(releases);
    }
    if (route === "/releases" && method === "POST") {
      const body = JSON.parse(config.input);
      assert.equal(body.target_commitish, sha);
      assert.equal(body.draft, true);
      assert.equal(body.make_latest, "false");
      const release = {
        ...body,
        id: 42,
        html_url: `https://github.com/owner/repo/releases/tag/${tag}`,
      };
      releases.push(release);
      events.push("draft");
      if (options.loseCreateResponse) throw httpError(502);
      return json(release);
    }
    if (route === "/releases/42" && method === "GET") return json(releases[0]);
    if (route === "/releases/42" && method === "PATCH") {
      const body = JSON.parse(config.input);
      assert.deepEqual(body, {
        draft: false,
        make_latest: env.CHANNEL === "beta" ? "false" : "true",
      });
      assert.equal(ref.type === "tag" ? sha : ref.sha, sha);
      Object.assign(releases[0], body);
      events.push("publish");
      if (options.losePublishResponse) throw httpError(502);
      return json(releases[0]);
    }
    if (route === "/releases/42/assets" && method === "GET") {
      return lines([...assets.values()].map(({ contents, ...metadata }) => metadata));
    }
    if (route.startsWith("/releases/42/assets?name=") && method === "POST") {
      assert.equal(releases[0].draft, true);
      const name = decodeURIComponent(route.split("=")[1]);
      assert.equal(assets.has(name), false, `attempted to overwrite ${name}`);
      const contents = readFileSync(args[args.indexOf("--input") + 1]);
      events.push(`upload:${name}`);
      options.upload?.({ name, contents, store, events });
      store(name, contents);
      return "";
    }
    if (route.startsWith("/releases/assets/") && method === "GET") {
      assert.ok(args.includes("Accept: application/octet-stream"));
      assert.equal(releases[0].draft, true);
      const asset = [...assets.values()].find(({ id }) => id === Number(route.split("/").at(-1)));
      events.push(`draft:${asset.name}`);
      writeFileSync(config.outputPath, options.badDraft === asset.name ? "bad" : asset.contents);
      return "";
    }
    assert.fail(`Unexpected command: ${command} ${args.join(" ")}`);
  }

  return {
    dir,
    env,
    ipa,
    apk,
    universal,
    packages,
    releases,
    assets,
    store,
    calls,
    events,
    publish: () => publishMobile({ cwd, env, run, wait: async () => {} }),
  };
}

test("publishes a Beta only after every draft asset is downloaded and verified", async (t) => {
  const f = fixture(t, { env: { INCLUDE_UNIVERSAL: "true", GITHUB_TOKEN: "other-token" } });
  await f.publish();
  const names = [...f.packages, "build-info.json", "SHA256SUMS.txt"];
  assert.deepEqual(new Set(f.assets.keys()), new Set(names));
  const sums = readFileSync(join(f.dir, "SHA256SUMS.txt"), "utf8");
  for (const name of names.slice(0, -1)) {
    const hash = createHash("sha256")
      .update(readFileSync(join(f.dir, name)))
      .digest("hex");
    assert.ok(sums.includes(`${hash}  ${name}\n`));
  }
  const info = JSON.parse(readFileSync(join(f.dir, "build-info.json"), "utf8"));
  assert.equal(info.sha, sha);
  assert.equal(info.buildNumber, "62");
  assert.equal(info.runId, "1234");
  assert.deepEqual(
    f.events.filter((event) => event.startsWith("draft:")),
    names.map((name) => `draft:${name}`),
  );
  assert.deepEqual(
    f.events.slice(f.events.indexOf("publish") + 1),
    names.map((name) => `public:${name}`),
  );
  assert.ok(f.events.indexOf(`draft:${names.at(-1)}`) < f.events.indexOf("publish"));
  assert.match(f.releases[0].body, /Install the ad-hoc signed IPA/);
  assert.match(f.releases[0].body, /docs\/mobile-releases\.md/);
  assert.ok(f.releases[0].body.includes(f.ipa));
  assert.match(readFileSync(f.env.GITHUB_STEP_SUMMARY, "utf8"), /Anonymous downloads verified/);
});

test("waits for a newly created draft to appear without creating a second one", async (context) => {
  const scenario = fixture(context, { delayedReads: 2 });
  await scenario.publish();
  assert.equal(scenario.releases.length, 1);
  assert.equal(scenario.releases[0].draft, false);
});

test("stable requires an existing matching tag and accepts an annotated tag", async (t) => {
  const env = { CHANNEL: "stable", RELEASE_VERSION: "1.5.0" };
  const missing = fixture(t, { env });
  await assert.rejects(missing.publish(), /Stable release requires existing tag/);
  assert.deepEqual(missing.events, []);
  const valid = fixture(t, { env, ref: { type: "tag", sha: otherSha } });
  await valid.publish();
  assert.equal(valid.releases[0].prerelease, false);
  assert.ok(!valid.events.includes("tag"));
});

test("invalid artifact sets fail before touching GitHub", async (t) => {
  const missing = fixture(t, { env: { INCLUDE_UNIVERSAL: "true" } });
  rmSync(join(missing.dir, missing.universal));
  await assert.rejects(missing.publish(), /Missing.*universal\.apk/);
  assert.deepEqual(missing.calls, []);
  const extra = fixture(t);
  writeFileSync(join(extra.dir, extra.universal), "unexpected APK");
  await assert.rejects(extra.publish(), /Unexpected.*universal\.apk/);
  assert.deepEqual(extra.calls, []);
});

test("wrong tag SHA, a published release, and another run's draft block uploads", async (t) => {
  const wrongTag = fixture(t, { ref: { type: "commit", sha: otherSha } });
  await assert.rejects(wrongTag.publish(), /Tag .* points to/);
  assert.deepEqual(wrongTag.events, []);
  for (const draft of [true, false]) {
    const f = fixture(t);
    f.releases.push({
      tag_name: `v${f.env.RELEASE_VERSION}`,
      draft,
      body: "<!-- mobile-publish run=999 -->",
    });
    await assert.rejects(f.publish(), draft ? /not owned by this run/ : /already published/);
    assert.deepEqual(f.events, []);
  }
});

test("a tag lookup error or a tag moved during draft verification blocks publication", async (t) => {
  const failedLookup = fixture(t, { tagError: 403 });
  await assert.rejects(failedLookup.publish(), /HTTP 403/);
  assert.deepEqual(failedLookup.events, []);
  const moved = fixture(t, { moveTag: "SHA256SUMS.txt" });
  await assert.rejects(moved.publish(), /Tag .* points to/);
  assert.equal(moved.releases[0].draft, true);
  assert.ok(!moved.events.includes("publish"));
});

test("reconciles lost draft and publish responses without repeating mutations", async (t) => {
  const f = fixture(t, { loseCreateResponse: true, losePublishResponse: true });
  await f.publish();
  assert.equal(f.events.filter((event) => event === "draft").length, 1);
  assert.equal(f.events.filter((event) => event === "publish").length, 1);
  assert.ok(f.events.includes(`public:${f.ipa}`));
});

test("retries missing uploads and reuses assets accepted before an ambiguous failure", async (t) => {
  const f = fixture(t, {
    upload({ name, contents, store, events }) {
      if (name.endsWith(".ipa")) {
        store(name, contents);
        throw httpError(502);
      }
      if (
        name.endsWith(".apk") &&
        events.filter((event) => event === `upload:${name}`).length === 1
      ) {
        throw httpError(502);
      }
    },
  });
  await f.publish();
  assert.equal(f.events.filter((event) => event === `upload:${f.ipa}`).length, 1);
  assert.equal(f.events.filter((event) => event === `upload:${f.apk}`).length, 2);
});

test("resumes its own draft while preserving assets, or stops on a conflicting asset", async (t) => {
  let failing = true;
  const f = fixture(t, {
    upload({ name }) {
      if (failing && name.endsWith(".apk")) throw httpError(502);
    },
  });
  await assert.rejects(f.publish(), /Upload failed.*apk/);
  assert.equal(f.releases[0].draft, true);
  f.store(f.apk, Buffer.alloc(0), "starter");
  await assert.rejects(f.publish(), /Existing asset.*apk/);
  assert.equal(f.events.filter((event) => event === `upload:${f.apk}`).length, 3);
  f.assets.delete(f.apk);
  failing = false;
  await f.publish();
  assert.equal(f.events.filter((event) => event === "draft").length, 1);
  assert.equal(f.events.filter((event) => event === `upload:${f.ipa}`).length, 1);
});

test("bad draft content blocks publication; bad anonymous content fails after publication", async (t) => {
  const draft = fixture(t, { badDraft: "build-info.json" });
  await assert.rejects(draft.publish(), /Draft verification failed.*build-info\.json/);
  assert.equal(draft.releases[0].draft, true);
  assert.ok(!draft.events.includes("publish"));
  const live = fixture(t, { badPublic: "SHA256SUMS.txt" });
  await assert.rejects(
    live.publish(),
    /published.*Anonymous verification failed.*SHA256SUMS\.txt/i,
  );
  assert.equal(live.releases[0].draft, false);
});

test("the CLI stops before any release operation when GH_TOKEN is missing", () => {
  const entry = fileURLToPath(new URL("./publish-mobile.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [entry], { encoding: "utf8", env: {} });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /GH_TOKEN is required/);
  assert.equal(result.stdout, "");
});
