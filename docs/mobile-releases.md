# Mobile releases

## Choose a workflow

| Trigger                                                 | Outcome                                                                                                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| PR or push to `main`                                    | CI checks. Documentation-only changes are skipped.                                                                     |
| `Mobile Build`                                          | Pick Android, iOS or both. Choose ARM64 or universal for Android. Download test artifacts from the run for seven days. |
| Add `build:android`, `build:ios` or `build:all` to a PR | Build the current PR merge commit once. Reapply the label to test a new revision.                                      |
| `Mobile Release` on `main`                              | Publish a Beta containing an IPA and an ARM64 APK. Select `include_universal` to add a second APK.                     |
| Push an exact `vX.Y.Z` tag                              | Publish a stable IPA and ARM64 APK from the tagged commit.                                                             |

Manual runs can reuse successful push CI for the exact commit on `main`.
Otherwise the checks run before packaging. Both platforms use the same
commit. Release commits must be reachable from `origin/main`.

## Versioning and recovery

The default Expo version in `apps/mobile/app.config.ts` is the native version.
Mobile Release continues after the old Beta 62 by adding 62 to its run
number. Its first run produces `1.5.0-beta.63` for native version `1.5.0`.
Add 10000 to the sequence for Android `versionCode` and iOS `CFBundleVersion`.
iOS keeps a numeric `CFBundleShortVersionString`. Preview runs use a separate
sequence and signing identity. Preserve the release workflow identity and
offset when updating it. The publisher rejects stale build numbers.

For stable releases, prepare the version and `apps/mobile/CHANGELOG.md` on
`main`, test both devices, then tag the tested commit. For example,
`git tag -a v1.6.0 <tested-sha> -m "Codex Relay 1.6.0"` followed by
`git push origin v1.6.0` requires Expo version `1.6.0`.

Use **Re-run failed jobs** to retain successful builds and the original version.
Only the publishing job can write mobile releases. It checks the tag, uploads
the complete set to a draft and downloads each asset to verify its size and
SHA-256 before publication. A retry can resume a matching draft from the same
run. A conflicting asset or foreign draft requires investigation. Never move
a published tag or replace a published package. If the final anonymous check
fails, inspect the public release and retry the downloads before issuing a
new version. The release may already be visible.

Download the packages and `build-info.json` alongside `SHA256SUMS.txt` and
run `shasum -a 256 -c SHA256SUMS.txt`. The manifest records the commit, run,
channel and build number. Check the Actions summary for size changes over
10% and ARM64 packages over 100 MiB.

## Installation and signing

Install the ad-hoc signed IPA with a compatible sideloading tool such as
TrollStore on supported devices. Android phones with `arm64-v8a` support can
install the ARM64 APK directly. Use a universal build for other supported ABIs.
Preview APKs use a disposable key. Older debug APKs and previews generally
cannot be updated in place with the release key. Uninstalling can erase local
settings and pairing data. Preserve the existing installation until migration
and access to the relay have been arranged.

Configure the `android-release` environment for `main` and trusted version tags
only. Restrict who can create those tags. Store the following environment secrets.

| Secret                            | Value                           |
| --------------------------------- | ------------------------------- |
| `ANDROID_RELEASE_KEYSTORE_BASE64` | Base64-encoded signing keystore |
| `ANDROID_RELEASE_STORE_PASSWORD`  | Store password                  |
| `ANDROID_RELEASE_KEY_ALIAS`       | Signing alias                   |
| `ANDROID_RELEASE_KEY_PASSWORD`    | Private key password            |
| `ANDROID_RELEASE_CERT_SHA256`     | SHA-256 certificate fingerprint |

Back up the encrypted keystore and its password separately. Restore the same
key and compare its certificate fingerprint before resuming releases. The
isolated signing job rejects mismatches. Never commit credentials.

Android compresses native libraries and the JS bundle. Measure cold start,
disk usage and multiline input on a device. Test scanning, notifications,
Markdown, attachments and reconnection before promoting a build. Set the
repository variable `ANDROID_ENABLE_R8=true` to test code and resource shrinking.
Leave it unset until those checks pass on the optimized build.

## Other channels

Preview and Beta use the beta update channel. Stable uses production.
These workflows never deploy OTA updates, submit to stores, update a running
Mac relay or publish npm packages. Use the separate [npm workflow](../.changeset/README.md)
and `pnpm build:macos` for local Catalyst builds.
