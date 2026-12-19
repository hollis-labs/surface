#!/usr/bin/env bash
# The harness page is built from this checkout's SDK sources, and its Go binary from the Surface
# release examples/go.mod pins. Build only from a tree whose files outside examples/ and .github/
# are exactly that release, so the page and the core are the same version. Run from examples/.
set -euo pipefail
v=$(GOWORK=off go list -m -f '{{.Version}}' github.com/hollis-labs/surface)
case "$v" in v[0-9]*.[0-9]*.[0-9]*) ;; *) echo "check-pin: examples/go.mod must pin a Surface release, not '$v'" >&2; exit 1 ;; esac
cd "$(git rev-parse --show-toplevel)"
git rev-parse -q --verify "refs/tags/$v" >/dev/null || git fetch -q --no-tags origin "refs/tags/$v:refs/tags/$v"
if ! git diff --quiet "$v" HEAD -- . ':(exclude)examples' ':(exclude).github'; then
  echo "check-pin: this tree differs from Surface $v outside examples/ and .github/:" >&2
  git diff --stat "$v" HEAD -- . ':(exclude)examples' ':(exclude).github' >&2
  exit 1
fi
echo "check-pin: SDK sources equal Surface $v"
