# Development integration consumer

This independent Go module keeps the full demo and real reusable-module integration tests
outside Surface's dependency graph. The demo still builds to the repository's `bin/demo`.
Root `go test ./...`, npm tests/typecheck/lint, package packing, gallery and production
core-page builds need no optional modules.

## Released dependencies and current SDK development

The independent `github.com/hollis-labs/surface/integration-harness` module pins Surface
`v0.29.0` and the public collection source selected in `go.mod`, with resolved checksums in
`go.sum`. Its distinct module path avoids overlapping the demo packages shipped inside
Surface v0.29.0. Root `go.mod` does not require the collection.

Install root npm dependencies with `npm ci`, then use the normal commands:

```sh
make demo
make integration-test integration-vet integration-typecheck
node examples/run.mjs browser entity-card-browser.mjs --out /tmp/entity-evidence
```

The runner builds `cmd/surface` from the root module first, copies the consumer modfile/sum
into a temporary directory, and applies a current-Surface replacement only to that copy.
It propagates `GOWORK=off` and `GOFLAGS` to generation, Vite and child Go commands, then
deletes the temporary directory. Collection Go and web sources resolve from the release
selected by the consumer's `go.mod`, without a sibling checkout. No replacement or workspace
file is checked in.

Current SDK aliases are deliberate: this harness tests Surface development against released
modules. It shares the root's locked npm build tooling and registry and exercises the framework
gallery as well as modules. It does not establish a released-only npm installation or an
external app's minimal registry closure; the collection and app consumers validate those.
The Go consumer can also be checked directly against its released requirements with
`GOWORK=off go test -race ./...` from `examples/`, without the development runner.

For explicit local collection development only, `COLLECTION_DIR=/path/to/collection` on
Make commands or `--collection-dir /path/to/collection` on the runner adds a temporary
collection replacement. Such runs print an override notice and do not count as released
collection evidence. The default commands do not use this option.

Browser fixtures also resolve React and React DOM explicitly from the harness. This matches
Vite's singleton handling and prevents external Go-cache sources from picking up another
React installation from an ancestor directory.

## Commands and coverage

- `make demo` / `make generate`: full demo build / regenerate under the nearest `go.mod`.
- `make integration-test integration-vet integration-typecheck`: Go race tests, frontend
  integration tests (including Cite scanner/chat regressions), the inherited collection
  model-call check, vet and consumer typecheck.
- `npm run dev`: demo hot reload, with disposable modfile setup.
- `node examples/run.mjs browser <script.mjs> ...`: the moved demo and contribution browser
  checks in `examples/scripts`, with temporary app data and browser profiles.
- `npm run lint` checks core; `npx biome check examples/web` checks consumer fixtures. The
  root style gate also scans consumer fixtures. Collection implementation/style tests belong
  to its release checks; Surface's immutable relocation ledger remains historical evidence.

The app manifest explicitly selects every Go import and web entry. Its generated imports
supply the demo web source list; `web/sources.mjs` maps those consumer-owned specifiers to
Go-selected source paths. No collection identity or module list is added to the Surface SDK.
Generic lifecycle/registration tests stay in core; tests that exercise actual Align/Chat,
Ops/Registry/Trackers bodies, and protocol scanners live here. Existing per-module tests
travel with the collection sources, including Workflow's intentional Align/Trackers samples.

The demo declares optional navigation through the existing `AppMeta.menu` API in
`web/src/demo-menu.ts`; the core defaults contain only page-owned views. The
`demo-menu.mjs` runtime check verifies that every served menu view remains reachable and
that non-menu/developer-only views stay hidden. Declared-menu deduplication applies to
repeated plain pins; pins with arguments keep their specialized destinations.
