# Codex Relay

[Workflow 使用指南（中文）](docs/workflow-guide.zh-CN.md)

<p align="center">
  <img src="./docs/readme-assets/icon.png" alt="Codex Relay app icon" width="96" />
</p>

<p align="center">
  <strong>Use Codex from your phone while the real work stays on your computer.</strong>
</p>

<p align="center">
  <a href="https://apps.apple.com/kr/app/codex-relay/id6764463488">
    <img
      alt="Download on the App Store"
      src="https://tools.applemediaservices.com/api/badges/download-on-the-app-store/black/en?size=250x83"
      height="40"
    />
  </a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/codex-relay"><img alt="npm" src="https://img.shields.io/npm/v/codex-relay?style=flat-square"></a>
  <a href="https://apps.apple.com/kr/app/codex-relay/id6764463488"><img alt="App Store" src="https://img.shields.io/badge/App%20Store-Codex%20Relay-111111?style=flat-square"></a>
  <img alt="Node.js" src="https://img.shields.io/badge/node-%3E%3D22.14-111111?style=flat-square">
  <img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-111111?style=flat-square">
  <img alt="Local first" src="https://img.shields.io/badge/local--first-yes-111111?style=flat-square">
</p>

Codex Relay is a mobile companion for the Codex CLI. It runs a local relay
server in your workspace, pairs with the mobile app over your own network, and
lets you follow or steer Codex sessions from your phone.

Codex Relay is an independent project. It is not affiliated with, endorsed by,
or sponsored by OpenAI or the OpenAI Codex team.

The project is intentionally local-first. Your code, shell, git state, and
Codex CLI session stay on your computer; the phone talks to the relay that you
run.

<p align="center">
  <img src="./docs/readme-assets/demo.gif" alt="Codex Relay mobile demo" width="60%" />
</p>

<p align="center">
  <img src="./docs/readme-assets/chat.png" alt="Codex Relay chat screen" width="23%" />
  <img src="./docs/readme-assets/workspace-preview.png" alt="Codex Relay workspace preview screen" width="23%" />
  <img src="./docs/readme-assets/web-preview.png" alt="Codex Relay web preview screen" width="23%" />
  <img src="./docs/readme-assets/settings.png" alt="Codex Relay settings screen" width="23%" />
</p>

## What It Does

- Stream Codex output from a local workspace to a paired mobile app.
- Send prompts, continue threads, and respond when Codex needs input.
- Review active threads, queued inputs, approvals, and workspace state.
- Preview git changes, local web output, files, and terminal surfaces from
  mobile.
- Choose separate turn-complete and action-required push notifications.
- Keep pairing and session data under your local relay state.
- Save multiple computer pairings and switch computers from mobile Settings.

### Files in conversations

Ask the assistant to share a generated file in the conversation. A Markdown link
to an artifact in that conversation's workspace, such as
`[Download IPA](./build/CodexRelay.ipa)`, appears as a file card. For files
outside the workspace or files with custom extensions, the assistant can copy
the file to `<Relay data directory>/deliveries/<uuid>/<filename>` and reply
with `[Download file](relay-file:<uuid>/<filename>)`. Use a fresh UUID for each
delivery and percent-encode spaces and other URL characters in the link.
Relay uses `CODEX_RELAY_HOME` as its data directory when configured. On macOS,
the default is `~/Library/Application Support/codex-relay`.

Tap **Download** to view progress, then **Save…** to open the system share
sheet and choose **Save to Files** or a compatible app. Relay downloads files
up to 200 MB over the secure pairing, resumes interrupted chunks from the last
received byte, and verifies the complete file before sharing.
Earlier cards remain downloadable while their source files are available.
HTTPS file links open at their original source.

## Quick Start

### Requirements

- Node.js 22.14 or newer
- Codex CLI installed and signed in
- [Codex Relay on your phone](https://apps.apple.com/kr/app/codex-relay/id6764463488)
- A network path from your phone to your computer

### 1. Start the relay

From the workspace where you want Codex to work:

```sh
npx codex-relay@latest
```

The relay prints a QR code, a mobile URL, and a `codex-relay://pair...` pairing
link.

### 2. Pair the app

Open the mobile app and scan the QR code printed by the relay. If scanning is
not available, paste the full `codex-relay://pair...` link into the app.

When the app shows an approval code, approve it from your computer:

```sh
npx codex-relay@latest approve XXXX-XXXX
```

Your phone can now talk to your local Codex session.

### 3. Optional: share a live session with your terminal

The default relay uses its own Codex app-server process. To make mobile and a terminal TUI use the same shared app-server, start the relay with:

```sh
npx codex-relay@latest --shared-app-server
```

When a shared app-server is already running, the relay attaches to it instead of starting another one. If the relay's own socket connection resets, it reconnects without deliberately stopping the shared app-server.

Then attach a new terminal TUI. On macOS, Linux, or WSL:

```sh
codex resume --remote unix://
```

On native Windows:

```powershell
codex resume --remote ws://127.0.0.1:8788
```

An already-running standalone TUI cannot be converted in place. Exit it and reconnect with `--remote`. Shared mode requires a recent Codex CLI with app-server and remote-resume support. It uses a Unix socket on macOS, Linux, and WSL, or a loopback-only WebSocket on Windows.

Shared mode uses Codex's experimental app-server transport. A directly connected terminal TUI has its own WebSocket connection, which the relay cannot observe or reconnect. If that terminal reports a socket reset while the thread continues on mobile, reconnect it with the matching remote endpoint above and append the thread ID if needed.

### Push notifications

After pairing, open **Settings > Notifications** in the mobile app and enable either or both alerts:

- **Turn complete** for completed or failed Codex turns
- **Remaining usage** to include the lowest remaining Codex limit in turn-complete alerts
- **Action required** for approval and input requests

The relay uses the thread title as the notification title so you can identify the conversation. When **Remaining usage** is enabled, a turn-complete alert also includes the most constrained percentage reported by Codex. It does not send prompts, responses, commands, or approval text through the push service. Push support requires a native mobile build that includes `expo-notifications`; an OTA update alone cannot add that native module.

## Network Setup

Your phone must be able to open the `Mobile:` URL printed by Codex Relay.

- Same Wi-Fi usually works.
- Tailscale is a good default when the devices are on different networks.

For multiple Macs or separate LAN and public server addresses, see
[Multiple computers and server addresses](docs/multiple-computers.md).

### Tailscale and Web Previews

Pairing only makes the Codex Relay server reachable. If you open a local web
app from the mobile Web preview, that app's port must also be reachable from
the phone.

When using Tailscale, prefer [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)
for preview ports so the iOS WebView loads the site over HTTPS. For example,
if your local app runs on `http://127.0.0.1:3000`:

```sh
tailscale serve 3000
```

Tailscale prints an `https://<machine>.<tailnet>.ts.net` URL. Open that HTTPS
URL in the mobile Web preview instead of `http://100.x.y.z:3000`. If the Web
preview says App Transport Security requires a secure connection, the app is
trying to load a plain HTTP URL; expose that same port with `tailscale serve`
or another HTTPS tunnel and retry.

The mobile Web preview also detects `http://100.x.y.z:<port>` and
`http://<machine>.<tailnet>.ts.net:<port>` URLs. When detected, tap **Serve**
in the Tailscale row to run Tailscale Serve for that port from the relay machine
and switch the preview to the returned HTTPS URL automatically.

## Contributing

Please use English as the default language for GitHub issues, pull requests,
and maintainer-facing discussions. If English is difficult, start with a short
English summary and then include the rest in the language you are most
comfortable using.

Before opening a connection issue, confirm the network checklist in the issue
template. Most pairing failures happen because the phone cannot reach the relay
URL printed by the computer.

Changes to the published `codex-relay` package should include a changeset:

```sh
pnpm changeset
```

Commit the generated file with the change. Dispatch `npm Release` on `main` to
prepare a release pull request, then dispatch `publish` after merge. See
[the Changesets guide](./.changeset/README.md) for the release process.

Use `Mobile Build` for test packages and `Mobile Release` on `main` for a
Beta with both an ARM64 APK and an IPA. Stable releases require explicit
`vX.Y.Z` tags. See [the mobile release guide](./docs/mobile-releases.md)
for versioning, tag commands, and OTA boundaries.

## Common Commands

| Command                                      | What it does                                        |
| -------------------------------------------- | --------------------------------------------------- |
| `npx codex-relay@latest`                     | Start the relay and print a pairing QR.             |
| `npx codex-relay@latest --bg`                | Keep the relay running in the background.           |
| `npx codex-relay@latest --shared-app-server` | Share live sessions with an attached terminal TUI.  |
| `npx codex-relay@latest qr`                  | Print the current pairing QR for an existing relay. |
| `npx codex-relay@latest approve XXXX-XXXX`   | Approve a pending mobile pairing request.           |
| `npx codex-relay@latest clear`               | Sign out every paired mobile app.                   |

## Local Mac App

On an Apple Silicon Mac, the mobile UI can also be built as a standalone
Mac Catalyst app with its JavaScript bundle embedded. It adapts to large screens
with a dedicated 3-column desktop workspace (a 56px left navigation rail, a resizable
thread sidebar, centered chat timeline, and an inline workspace preview pane) and
a minimum window size of 1200×720, while preserving the existing touch adaptations
on iPad and iPhone. It does not need Metro at runtime; it connects to the same local
relay and keeps its own pairing.

```sh
pnpm install --frozen-lockfile
pnpm build:macos
```

The app is written to `dist/macos/Codex Relay Mac.app` along with a
`build-info.json` record. Copy it into `~/Applications` to install it. Generated
native files stay under `build/macos` and do not replace `apps/mobile/ios`.
Use `pnpm build:macos --prepare-only` to validate project generation without
installing Pods or compiling.

Native math rendering, the system barcode scanner, push registration, and
mobile OTA updates are intentionally unavailable in the local Mac build. See
the generated project validation and `scripts/macos` for the compatibility
boundary.

## Configuration

The relay listens on `0.0.0.0:8787` by default.

| Variable                      | Purpose                                                             |
| ----------------------------- | ------------------------------------------------------------------- |
| `PORT`                        | Server port. Defaults to `8787`.                                    |
| `HOST`                        | Listen host. Defaults to `0.0.0.0`.                                 |
| `CODEX_RELAY_WORKSPACE_PATH`  | Workspace path Codex should use. Defaults to the current directory. |
| `CODEX_RELAY_AUTH_DB_PATH`    | Pairing and session database path.                                  |
| `CODEX_RELAY_APP_SERVER_MODE` | `socket` for shared terminal/mobile sessions; defaults to `stdio`.  |
| `CODEX_BIN`                   | Codex CLI executable path.                                          |
| `CODEX_HOME`                  | Codex home directory for reading local session metadata.            |

Background mode writes runtime files under `.codex-relay/` in the current
workspace, including server logs, process state, and pairing data.

## Troubleshooting

If `qr` cannot find a server, start one first:

```sh
npx codex-relay@latest
```

If another process is using the local pairing database, use the existing server:

```sh
npx codex-relay@latest qr
```

If the mobile app cannot connect, confirm that the phone can reach the printed
`Mobile:` URL and that your firewall allows traffic on the relay port.

Connection checklist:

- Are the phone and computer on the same Wi-Fi or LAN?
- If keeping the same network is difficult, are both devices connected through
  Tailscale or another reachable private network?
- Can the phone open the exact `Mobile:` URL printed by the relay?
- Does the computer firewall allow inbound traffic on the relay port, usually
  `8787`?

## License

Codex Relay is licensed under the Apache License 2.0. See [LICENSE](./LICENSE).

The Codex Relay name, logos, app icons, screenshots, and other brand assets are
not licensed under Apache-2.0. See [TRADEMARKS.md](./TRADEMARKS.md).
