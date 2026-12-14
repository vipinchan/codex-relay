# Changesets

Changes to the published `codex-relay` package should include a changeset.

Run:

```sh
pnpm changeset
```

Select `codex-relay`, choose the appropriate semantic version bump, and write
a concise user-facing summary. Commit the generated Markdown file with the
change. Repository-only changes that do not affect the published package do
not need a changeset.

Do not edit the package version or changelog manually. Run `npm Release` on
`main` with `prepare` to create or update the release pull request. After
merging it, check the version on `main` and dispatch `publish` to run Changesets.
Ordinary pushes never publish packages.

The workflow uses npm Trusted Publishing when it is configured for
`gronxb/codex-relay` and `.github/workflows/release.yml`. A repository
`NPM_TOKEN` secret remains supported as a fallback. GitHub Actions must also
be allowed to create pull requests in the repository workflow settings.

This automation only releases the npm package. Mobile native releases use
`main` Beta builds and explicit stable version tags; see
[Mobile releases](../docs/mobile-releases.md). Mobile changesets no longer
trigger automatic release PRs or production OTA deployments.
