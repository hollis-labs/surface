#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
go build -o "$build/journals" ./scripts/workspaces
node_modules/.bin/tsc --noEmit -p scripts/workspaces/tsconfig.json
SURFACE_OUT="$build/page" node_modules/.bin/vite build --config scripts/workspaces/vite.config.mjs
node scripts/workspaces/check.mjs "${1:-../review}" "$build/journals" "$build/page"
