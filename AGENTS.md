# Surface

Start every UI change, including a mock, with the [Surface authoring runbook](docs/authoring.md) and [parts map](docs/parts.md). Use the real controls with fixture data. Check the consumer’s active styles and behavior before accepting a port.

A framework for agent development environments (ADEs): the Surface core plus modules, compiled into an app binary. Built on [Substrate](https://github.com/hollis-labs/substrate).
Not: a place for app-specific code (that is a module), an agent runtime (the agent is embedded behind a seam), an approvals system (Gatecrasher's; there is a hook), or a data service (interface only).

## Start here

- `module/` — the contract. The ONLY Surface package a module imports: `Module`, `Manifest` (views, commands, tools, store, settings, slots) and `Host` (desk, store, config, events, marks, routes).
- `core/` — the public assembly (`core.New`). Everything else is under `core/internal/`: `kernel` (assembles modules, hosts, the desk's own tools and commands), `desk` (the window manager and saved layouts; the state lives in the server), `config` (live settings in the database), `events`, `marks`, `storage`, `api` (HTTP, SSE, MCP), `agent`, `slots`, `router`, `reflex`.
- Reusable modules live in `hollis-labs/manifold-modules`, at `modules/<id>/` (Go and `web/index.tsx`). Its scratch module is the template.
- `examples/` — independent Go integration consumer, with the full demo and real-module tests. See `examples/README.md`; root SDK checks do not require the collection.
- `packages/` — the npm packages (`@hollis-labs/surface-*`): `chat`, `cards`, `genui` (behaviour, no styling), `theme` (the palettes and tokens), `page` (the page core, built from `web/src`) and `ui` (the `ui` tool; `scripts/ui.mjs` runs it here). One version for everything; `docs/releasing.md`.
- `registry/` — the `@surface` component registry and the theme (`registry/README.md`). Installed copies are in `web/src/components/ui`; `ui.lock.json` records them.
- `web/` — the page's core (`src/desk`, `src/agent`, `src/sdk`). A module's web code imports only `@hollis-labs/surface-page/sdk` (published from `packages/page`). The examples web configuration resolves external module sources with the consumer’s dependencies.
- `apps/<name>/surface.yaml` — an app: its modules. Everything else in the directory is GENERATED (`make generate`); do not edit it.
- `cmd/surface` — the generator's command; `generate/` — the generator as a library. `app/` — the generated main's body (Substrate boot, serve, the client CLI).
- `docs/architecture.md` first, then `docs/writing-a-module.md`.
- For UI work, start with the [component lookup](docs/design-system.md#first-step-for-every-ui-change). Check the selected registry, source and nearest working example before building a mock or view. Reuse or compose existing primitives first.

The embedded agent uses Nanite on the durable conversation wire by default. Runtime settings belong
in its agent directory's `host.yaml`; the `host` runner is retired. Stored transcripts are preserved.

## Commands

```sh
make demo                           # generate, build the page, build bin/demo (the CI/dev preset)
make generate                       # regenerate wiring after editing a surface.yaml
make test vet lint                  # go test -race, go vet, golangci-lint
npm run typecheck && npm run lint   # the page
make ui-build ui-verify             # regenerate the registry; check the page's copies match it
make scan                           # secrets / hosts / private paths, tree and history
make pack-check                     # pack the npm packages, install the tarballs elsewhere, use them
npm run dev        # the page with hot reload, against a running bin/demo
```

## Boundaries

- **The seam.** A module imports `module` and nothing else of Surface but the helpers beside it: `module/tetherlink` (reaching Tether: Caster, Torque, mail, over MCP), `module/collab` (Caster's collab namespace as Basalisk keeps it, collab/v1: documents with revisions, conflicts and marks, so Desk and Basalisk share them) and the test helpers `module/moduletest` and `module/collab/collabtest`. the collection and `examples/integration/modules/seam_test.go` and Go's `internal` rule enforce it; `module/collab` itself imports only `module/tetherlink`, the standard library and YAML. If a module needs something the Host lacks, add it to the contract; do not reach around it.
- **Anything that draws comes from the registry, and a look is changed there, not in the app.** Read [`docs/gui.md`](docs/gui.md) before styling anything. Build views from `@/components/ui/*`; no raw `<button>`, `<input>`, `<select>` or `<textarea>`, and no restyling a component beyond layout. Never edit a file under `web/src/components/ui`: change `registry/ui`, run `make ui-build`, then `node scripts/ui.mjs sync`, and add the component's specimen to the gallery (`web/src/gallery`). A colour, radius or font is changed in `registry/theme/surface.css`. `make ui-verify` and lint enforce this.
- **The desk is the server's.** The page never changes window state by itself: it posts an action and draws what the stream returns. That is what lets the owner, the embedded agent and an outside client (MCP, API, CLI) drive the same desk. So agent tools are Go (`module.Tool.Run`), never page code.
- **Config is two things.** App settings (`module.Setting`) live in the app's database and take effect live: read them at the moment of use (`Host.Config`), never cache one, never require a restart. Agent and harness config (model, gateway, key file) lives in files.
- **Events.** After a write, publish `<module>.<thing>` on the bus; views listen with `useEvent` and refresh. Do not poll.
- **Marks are the core's.** Pin notes with `Host.Marks()` against a ref (`"<module>:<id>"`); do not build a module-local comment store.
- **Auth follows the app selection.** `auth: identity` uses Substrate identity for protected app APIs and MCP, including on loopback; see `docs/sign-in.md`. Omitted or `off` retains the loopback-only mode. The maintained Manifold desk preset explicitly selects identity; preserve each existing app’s selected policy rather than changing auth as part of an unrelated feature.
- **Substrate supplies mechanism** (config file, logging, health, HTTP lifecycle, the database handle). Pins follow Substrate's BOM (`make pins`).
- The repo is public. No secrets, internal hosts, internal addresses or personal paths in files, commits or CI (`make scan`). Tags and releases are the owner's decision.
- Use a disposable `<APP>_DATA_DIR` for tests and browser checks.

- `scaffolding/` is an independent Go module containing Surface’s Folio preset pack and conformance tests. The renderer/generic presets live in Substrate’s `folio/` module. Do not duplicate the generic agent-dir layer here. Test the pack from `scaffolding/`; root app builds do not import it.
