# Releasing Surface

Surface has one version. A tag `vX.Y.Z` on this repository is, all at once:

- the registry an app outside this repository reads (`"ref": "vX.Y.Z"` in its `ui.lock.json`);
- the Go module version (`go get github.com/hollis-labs/surface@vX.Y.Z`);
- the version of every npm package: `@hollis-labs/surface-chat`, `-cards`, `-genui`, `-theme`, `-page` and `-ui`.

So "which Surface is this app on" has one answer. Releases are run by the release manager (the `hollis-release-manager` GitHub App, acting for an agent with the owner's standing permission) or by the owner.

## Steps

1. **Version and changelog, in a pull request.** `node scripts/version.mjs X.Y.Z` sets every package (and the
   page's pins on its siblings); add a `## [X.Y.Z] - YYYY-MM-DD` section to `CHANGELOG.md` reconciled with
   `git log --oneline <last tag>..HEAD`. The full suite passes, including `make pack-check`. Merge with a merge
   commit.
2. **Tag the merge commit.** On a clean `main`: `git tag -a vX.Y.Z -m "Surface vX.Y.Z"`, then
   `git push origin refs/tags/vX.Y.Z`. A pushed tag is never moved or reused. Check the registry answers at it:
   `curl -sf https://raw.githubusercontent.com/hollis-labs/surface/vX.Y.Z/registry/r/button.json`.
3. **Publish to npm.** The local `release-surface` workflow checks a release tag on main with successful CI, resolves its immutable commit, checks package versions, builds and pack-checks all six packages, then publishes in dependency order. Stable versions use npm dist-tag `latest`; prereleases use `next` so candidate validation does not move the stable channel. `RELEASE_ACTORS` gates the dispatcher and re-run actor. Dry run is the default and requires no npm credential; it checks every package even when its version is already published.

   ```sh
   gh workflow run release-surface -R hollis-labs/surface -f ref=vX.Y.Z -f dry_run=true
   gh workflow run release-surface -R hollis-labs/surface -f ref=vX.Y.Z -f dry_run=false
   ```

   **Publishing credential:** the organization `NPM_TOKEN` secret is shared with Surface and frontend-support. Surface's `npm-release` environment restricts execution to main and intentionally has no environment-level token override. Rotate the existing organization secret in one place. The workflow fails closed without it. Run the manual `verify-npm-access` workflow from main to check authentication and reported write access to all six existing packages without publishing. This does not prove token-specific publication restrictions or a successful publish. Keep frontend-support's publisher available until verification and cutover are complete. Never dispatch both publishers for one release.

4. **Verify.** `npm view @hollis-labs/surface-page version` answers `X.Y.Z` (a new name can 404 for a minute),
   and `go get github.com/hollis-labs/surface@vX.Y.Z` resolves from an empty module.

npm names and versions are permanent. A mistake is fixed with a new patch version, never by republishing.

The packages currently publish without npm provenance. Publisher relocation keeps that behavior; provenance can be enabled separately after credential migration.

## Maintenance lines

A fix for consumers still on an older minor version (an app not yet moved to the current line)
is released from a maintenance branch `release/X.Y`, started at that line's last tag. Changes
reach it by pull request, with the same CI as main. Its CI must run on our own runners and on a
push to `release/**`, so the merge commit has the successful `ci` run the gate requires.

1. Version and changelog in a pull request to `release/X.Y` (`node scripts/version.mjs X.Y.Z`);
   the branch's `scripts/publish-packages.sh` must honour `NPM_DIST_TAG` (the workflow refuses
   otherwise).
2. Tag the merge commit on `release/X.Y` as on main.
3. Dispatch `release-surface` from main with the tag, dry run first. The gate finds the tag on
   `release/X.Y` instead of main and publishes under npm dist-tag `legacy-X.Y`; `latest` and
   `next` do not move. Consumers pin the exact version.
4. Verify as for any release, and that `npm view @hollis-labs/surface-page dist-tags` still has
   `latest` on the current line.

The Go module and the registry need nothing more: the tag is the version.

## Release candidates

Use an exact prerelease version (for example `0.26.0-rc.1`) across all six packages,
the Go tag and the registry ref (`v0.26.0-rc.1`). The versioned candidate must be
merged to main with green CI before the release manager tags and publishes it,
using the same dry-run and publishing workflow as a stable release. Do not reuse
or move a candidate tag; corrections get the next RC number.

Consumers pin the exact RC in Go and npm, set the same registry ref, sync copies
and run their normal verification, build and CI commands. A local replacement or
tarball experiment is useful compatibility evidence but does not satisfy the
published release-coherence gate. Stable publication requires a new versioned
commit and tag after candidate acceptance, followed by final consumer verification.

`node --test scripts/publish-packages.test.mjs` checks stable/prerelease routing,
dry runs, publication order, skips and failure handling without contacting npm.
