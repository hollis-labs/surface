# Changelog

One version for the whole of Surface: the registry at the tag, the Go module and the
`@hollis-labs/surface-*` npm packages (`docs/releasing.md`).

## [Unreleased]

## [0.42.0] - 2027-01-01

- The page SDK shares a selection and scoped routing rules between views. Owner
  rules, undo, pending confirmations and provider replacement work without reload.
  Keyed reads discard late answers. Saved columns carry slot IDs between hosts.
- The registry adds RangeControl and RevisionCompare. The gallery includes
  keyboard ranges, revision pins, a read-only terminal transcript, cited lines
  and linked reader and capture previews.
- Save as is provided by selected modules through ModuleWeb.saveAs. Upgrade the module collection alongside the SDK to retain these actions.
- Restore focus after outside dismissal and stop an old send confirmation from
  reaching a replacement provider.

## [0.41.0] - 2026-12-31

- `RadialActions` (page SDK) and the `radial-menu` registry item: a second way to choose among an object's registered Object Actions, on a wheel of four or eight fixed places. Press and drag the trigger onto a place, or click it, or use the keyboard (digits, arrows, Enter; Escape or the hub steps back out of a submenu). A release away from every place, Escape or an outside press cancels and returns focus to the trigger. It reads the same `registerObjectAction` registrations as `ObjectActionsMenu` and `nearbyFromAction`, looks the action up again when it runs (a withdrawn or replaced action is refused, a stale callback cannot fire), runs it once, and hands one `RadialReceipt` to `onReceipt`. It adds no action store. New gallery addresses: `display/radial-actions`, `display/radial-actions-eight` and `display/radial-actions-run`.
- Object Actions: `run` may answer the shared `ObjectActionOutcome` (`{ status: "done" | "cancelled" | "failed" }`; nothing is still done). The built-in Send to… answers after the owner's confirmation and the send, so the radial's `onReceipt` fires only for a confirmed, successful run and `onCancel` for a declined one. A radial submenu's destinations are fixed by id when it opens (a removed or reordered target keeps its place, disabled, and nothing else fires there), and each run belongs to the opening of the wheel that started it: clicking away while a choice works is not a cancel, and a late finish or failure cannot close or refocus a newer wheel. `npm run test:radial-actions` drives these in the gallery.
- Send to…: two providers may now offer the same target `id` (`SendTarget.id` is unique within a provider, as documented). A destination is told apart by its provider and its id together (`sendDestinationsFor` returns each target with its `identity`), so in the shared Send to… action, the radial and the cite menu a place that showed one provider's target is never run as another's, and a provider withdrawn while a submenu is open leaves its place disabled and the other where it was. Backward compatible: where an id is offered by only one provider the child id stays `send-to.<id>` (and `sendTargetsFor` and `registerSendTargets` are unchanged); where two offer one id, each child id is `send-to.<registration>:<id>`. Object Action children may carry optional `identity` and `alias` (a looser name used only where no other destination shares the id, so a provider registered anew is still found).
- Send to…: a place that showed one provider's target is no longer taken over by another provider's target of the same `id` when the first merely stops being eligible. With both providers still registered, A eligible when the submenu opens, then B enabled and A not, slot 1 stays a disabled A and nothing opens for B (key, pointer release or a choice already pending) until the submenu is reopened. A destination is found again by its `alias` (internal: its target id plus a token for the same `SendTarget` object, never its label; the public child id stays `send-to.<id>`) only after its provider was withdrawn and only when the new registration offers that same target object, so another provider's target with the same id and label (a second workspace's Inbox) never takes the place, per the new optional `ObjectActionDef.destinationWithdrawn(identity)` (`sendDestinationWithdrawn` for Send to…).

## [0.40.1] - 2026-12-27

- Cite cards and records show their actions as icons alone: View, Open, Copy link (or Copy reference), Send to… and the refresh buttons are `IconButton`s, each named by its tooltip and its accessible name. The tooltip shows on hover and on keyboard focus. Copy shows a check, and its tooltip, accessible name and a polite status say "Copied". Keyboard behaviour is unchanged: the focus order is the same, and one Escape from a focused action still closes the card back to its chip, or closes the record's drawer (`CiteActions`), even with a tooltip open. A module's registered action (`registerCiteAction`) should draw itself the same way.

## [0.40.0] - 2026-12-27

- Tether chat (`tether` in the agent config): a new `consumer` field (or `SURFACE_TETHER_CONSUMER`) sends `X-Tether-Consumer` on every request forwarded to Tether, so a host with a consumer guard keeps the app to its own sessions. A page-sent `X-Tether-Consumer` or `X-Tether-Any-Consumer`, and the `any_consumer` query parameter (any case or escaping), are always dropped; other query parameters pass byte for byte. Empty sends none.
- A bare ULID in a message's prose is a chip only once it resolves to a record, as one in inline code already was; until then, and when nothing is found, it is the text as written. `tesseract:ULID`, `tesseract.item:ULID` and links are chips as before, with no lookup.
- The composer and plain-text references (`CiteText`, as in an owner's sent message) now read text exactly as a rendered message does (`citeSegments`): a bare ULID is a chip only once it resolves, and a code span that is wholly one reference is that reference's chip, labelled without its backticks. The corpus checks plain text against the rendered result. What is sent to the agent is unchanged.

## [0.39.0] - 2026-12-27

- Inline code that is wholly one known reference becomes that reference's chip, labelled without the backticks. Anything else in backticks stays code. A detection corpus (`web/src/cite/corpus.json`, fabricated values) guards the detectors against regressions, and the misses it found are fixed.
- New page detectors for Tesseract items and keys (`createTesseractKinds`, including the handoff form "workspace NAMESPACE, key KEY") and Tether sessions (`createSessionKind`). They are exported but not registered by default; the modules that resolve them register them.
- **Send to…**: modules offer destinations with `registerSendTargets`, and a built-in object action lists them on any object, including cite chips and cards. Every send goes through `sendWithConfirmation`, a dialog naming the target and what is sent, with Cancel focused by default. Nothing is sent without Send. Every reference's card and record shows Send to… after Open and Copy link when a target is offered.
- Sign-in: when Substrate's `auth.mode` is `off`, a request with no valid credential is served as an owner-role operator. Verified credentials and enforce mode are unchanged.

- References the owner pastes or types become chips: in the composer, drawn behind the unchanged text (`PromptInputTextarea marks`, a mirror of the textarea's type and box), and in the sent message. A user turn draws its references with `CiteText asWritten`, chips that say exactly what was written. Backspace just after a chip, or Escape just after a paste (the caret not moved since), keeps it as text: that occurrence, in the composer and in the one turn it is sent in. The text sent and the text shown are byte for byte what the composer has, so no normalisation is applied. A polite live region says what was recognised and what was kept as text. The SDK adds `useComposerChips` (with `plainKeys` and `keepAsText`), and `keepPlainReferences`, `plainReferencesFor` and `usePlainReferences`, which bind what a sent turn keeps as text to that turn's id.

- Cite previews by content type. An HTML artifact or file previews as the rendered page in a sandbox with no scripts, and its source is on its own highlighted tab; it never previews as raw HTML. Markdown is rendered (Document · Source), code is highlighted with the cited lines marked, and JSON is pretty-printed with a Fields tab. Images, video and audio show inline, with the player's own controls and a waveform for audio. A web URL shows a card with the site's title and image when the app provides a link previewer (`setLinkPreviewer`). A reference that cites lines of a Markdown or JSON file shows that source with the lines marked.
- Every Cite card leads with View, Open and Copy link (Copy reference when there is no address). The record's header shows its address as a real link, with Open and Copy link. Web URL chips open the page directly; the card still shows on hover and focus.
- Keyboard: focus on a chip opens its card. ArrowDown moves into the card's actions and Escape returns to the chip. Enter opens the record, which is a bottom sheet in a narrow window.
- New registry items: `cite-preview` (the tile, page frame, image, video, audio, web card, URL link, facts and the message media strip) and `code-lines` (role-tagged highlighted tokens, line numbers and cited-line marks). `CiteCard` takes `family` and `url` and is drawn in three bands. `CiteRecordHeader` takes `family` and `url`.
- Highlight hook: `setCodeHighlighter` installs an app highlighter for Cite previews and Markdown code blocks. It is async, batched by language, cached by content and returns role-tagged tokens, never HTML. When no highlighter is installed, or it fails, highlight.js (lowlight) highlights in the page.
- A chat message shows a strip of thumbnails for the images, videos and audio files it refers to.

- References are coloured by kind family where the palette opts in. Palettes may state `kindRef`, `kindTask`, `kindForge`, `kindFile`, `kindKnowledge` and `kindAgent` (theme roles `--kind-*`); `CiteChip` takes a `family` and Cite sets it from the reference's kind. Palettes that state none, including Graphite and Surface Dark/Light, draw exactly as before.
- Parchment opts in, with a bluer link (`#1d64a0`) underlined in Markdown and on URL chips. New **Parchment Dark** palette (`parchment-dark`) has the same hue families tuned for WCAG AA on dark surfaces.

## [0.38.0] - 2026-12-19

- Embed read-only diagrams with [DiagramView](registry/README.md#embedding-a-diagram). Pass saved v1 JSON or a graph with automatic layout. The gallery includes a release workflow example.
- Inline diagrams and exports share SVG framing, including return paths and edge labels. Automatic layout now places ungrouped endpoints on either side of a named lane. Theme colors follow the surrounding app, including light palettes using CSS color mixes.
- The registry discovers package dependencies in companion TypeScript files. Align the Go SDK, npm packages and registry, then install the `diagram` item. New app presets select this release.

## [0.37.1] - 2026-12-19

- Resizing a sidebar now follows the pointer continuously when an app saves the width during the drag. Reopening the sidebar restores the last width.
- Sync the `sidebar` registry component and rebuild the page to pick up the fix. The app presets now select this release.

## [0.37.0] - 2026-12-18

- Navigation rows can render real links with separate actions. Touch users can reach the actions without hovering.
- A nearby chooser can offer the same destinations for a native link drag, a short drag from an icon, a click or the keyboard. The source keeps its existing transfer format.
- See the navigation row in the gallery and the [parts guide](docs/parts.md). Align the Go, npm and registry versions and sync the `item` component before using link rows. The app presets now select this release.

## [0.36.0] - 2026-12-18

- Compose responsive activity views with `dashboard-header`, `dashboard-feed` and `activity-histogram`. Parchment gains opt-in dashboard backgrounds, display type and chart tokens.
- Compose illustrated collections with `editorial-bar`, `illustrated-cover` and `illustrated-item`. Buttons support a cover variant and a taller icon size. The new Canopy palette keeps the default theme picker unchanged.
- Try `display/activity`, `display/illustrated` and `theme/palette-canopy` in the gallery. The [parts guide](docs/parts.md) covers installation, narrow navigation, scroll ownership, precise drop targets and visual comparison with an approved screen.
- Update the Go module, npm packages and registry ref together. Sync installed items before adding the new controls. New scaffolding presets default to this version.

## [0.35.1] - 2026-12-18

- Use the [authoring runbook](docs/authoring.md) and [parts map](docs/parts.md) for both studies and applications. They cover ownership, selection, composition, missing controls and verifying adoption in the running consumer.
- Settings categories now use the shared navigation row. Rows use the theme selection fill, with a separate keyboard focus indicator. The theme supplies the optional design grid.
- The dashboard fills its containing pane even in a wrapping row. Catalogue entries expose secondary items with `alsoShows` for discovery.
- Each composition catalogue preview now demonstrates its actual SDK export. New gallery addresses include `display/nearby`, `display/dashboard`, `display/reference`, `display/columns`, `display/shell` and `view-kit/navigation-row`. Existing addresses are preserved.
- Consumers should align package pins and the registry ref, sync installed controls and the theme, rebuild and review the selected and focused states.

## [0.35.0] - 2026-12-18

- Parchment adds a warm light palette. Compose a responsive dashboard with `DashboardLayout`, `MetricTile` and an optional inspector. Nearby choices gain large tiles, center alignment and a configurable response to missed drops.
- Opt into a single work area with `shell: "single"`. The page SDK includes shell controls, registered block trees and columns, reference previews and a composition catalogue. Gallery boards can be saved and read back.
- The design runbook and agent guidance start with registry, SDK and working example discovery.

- The Substrate pin moves to `42b45b498b3b` (hollis-labs/substrate#111, #112), with libs `agent/agentdir` v0.7.0 and `agent/chat` v0.4.1 from its BOM. Identity gains API-key rotation with an overlap, Outpost key import and revocation that reaches tokens minted from a key. The session cookie is now named for the copy of the app: `<app>_<8 hex>_session` when `<APP>_PUBLIC_URL` is set or the app listens on a port other than 8080, so two copies on one host no longer sign each other out. Apps with sign-in that set `addr` or a public URL get the new name once: people sign in again. `identity.cookie_name` in `SUBSTRATE_CONFIG` chooses the name (docs/sign-in.md, "Several copies on one host").
- Sign-in gate: the sign-in, owner setup, invite, recovery and password-change forms post, name every input and carry the username for password-only forms, so standard password managers save and fill them. The gate's heading and the browser tab name the app ("Sign in to My App", tab "Sign in · My App").
- `NearbyChooser` and `nearbyFromAction` in `@hollis-labs/surface-page/sdk`: choose a nearby destination for one action by a short drag, a click or the keyboard. The app supplies the legal targets and the command. The choice is checked against the current targets before it runs, and a refusal shows its reason. `nearbyFromAction` binds it to an action registered with `registerObjectAction`.
- The embedded agent handles app events on one worker with a queue of 1024, dropping the oldest when full, so a `Describe` or `Knowledge` that runs a command can no longer start unbounded goroutines. Both must be pure reads (#189).

## [0.34.1] - 2026-12-15

- Core Places SSH transport: enable OpenSSH `ControlMaster=auto` (`ControlPersist=60`, per-user `0700` socket directory under `/tmp` / `TempDir`) so repeated remote Place operations reuse a single SSH connection instead of hitting `sshd` `MaxStartups` rate limits, and collapse remote `ReadDir` from two SSH calls to one while preserving symlink containment and credential denylist checks.

## [0.34.0] - 2026-12-15

- Core Places: shared local and SSH remote folder locations move into Surface core (`module.Places`, `module.PlacesOf(h)`, migration `0006_places.sql`, `GET`/`POST /api/places`, `DELETE /api/places/{id}`). Any module can list, read, write, move, delete, and search inside registered local or SSH places through one containment guard and credential denylist. `@hollis-labs/surface-page/sdk` exports `Place`, `usePlaces`, `listPlaces`, `addPlace`, and `removePlace`, and Settings adds a **Places** section (#186).
- Theme & UI: Mint becomes the default look with Foundation roles as the base theme; dialogs, menus, fields, tables, avatars, cards, chat surfaces, and the agent panel use shared type roles, surface shadows, primary `Badge` tone, `choice` `Button` variant, and visible keyboard focus in forced colors (#178, #179, #180, #181, #182, #183).
- Personal workspaces: identity-gated apps can host isolated per-user Surface kernels via `core.NewWorkspaces`, with private conversation database permissions (#184).
- Chat & Desk: owner-scoped chat access with optional text-only Assistant replies (#175), and local HTTP/1 event streams yield periodically when many tabs are open so queued desk requests are not starved (#185).
- CI & examples: added the Basalisk design-line example harness and CI job timeouts / browser teardown (#176, #177).

## [0.33.1] - 2026-12-13

- Warden tokens recover from a lost answer by themselves. `core/internal/wardentoken` adopts Warden's mint-retry contract: each refresh carries a fresh random `mint_id`, kept in the `.inflight` marker (now Warden's JSON format, mode 0600) and never logged. When an answer is lost (a proxy 502 while Warden restarts, a cut connection, a timeout, a failed save), a later mint retries the same rotation with the same parent and mint id: paced from 5 seconds doubling to 5 minutes, and only after Warden's discovery document advertises `mint_retry_window_seconds` > 0. Before this, a lost answer stopped minting until an operator re-enrolled. Against a Warden without a retry window, markers without a mint id (from earlier Surface releases), and parents Warden refused (`invalid_grant`, now recorded as a dead marker), minting still stops as before. Redirects are never followed on the token call, only Warden's own OAuth refusals clear a marker, and waiting for the parent file's lock ends with the caller's context (#172).

## [0.33.0] - 2026-12-12

- Settings: Substrate's `telemetry` module is in **Settings → Integrations → Telemetry** (and Module Preferences): `enabled`, `endpoint`, `environment` and `runtime_metrics`. `enabled` and `endpoint` are owner-only, and `endpoint` must be `host:port` without a scheme. Stored values apply at start, with the exporters starting at most once and already configured, and every change applies at once, with no restart. Apps without the module show no telemetry settings (#168, #170).
- Telemetry traces the whole Surface API, not only `/healthz`: `core.App.Handler` is wrapped with the module's middleware, and spans and metrics are labelled by route pattern (a module's own pattern under `/api/m/`) (#168).
- `surface generate` adds `telemetry` to every app's `substrate.yaml`. It stays off until the setting, `HOLLIS_OTEL_ENABLED` or `<APP>_OTEL_ENABLED` turns it on; regenerate to pick it up (#168).

## [0.32.0] - 2026-12-12

- The Substrate pin moves to `70c58ddc26e8`, which adds Substrate's `telemetry` module (hollis-labs/substrate#108): OpenTelemetry traces and metrics over OTLP HTTP. It is off by default; turn it on with `telemetry.enabled` in the app's config, or with the existing `HOLLIS_OTEL_ENABLED` / `<APP>_OTEL_ENABLED` switches. With it on, httphost gives every request one server span and one `hollis.http.request` metric point. Its settings are not yet in Surface's Settings window.

## [0.31.0] - 2026-12-12

- Requests: the owner can **Settle** a request so it leaves the waiting queue, the attention count and bulk approvals, find it again under **Filters → Settled**, and **Restore to list**. Stored by request ID across windows, browsers and restarts (`GET`/`PUT /api/attend/settled`, owner only; migration `attend 0002`). The underlying decision and any waiting caller are unchanged. Selected-request actions are grouped in the sticky footer, with primary proposal actions anchored right (#164).
- Settings: `module.Setting.Section` groups a module's settings into tabs. Settings with `Section: "Integrations"` also appear in **Settings → Integrations** under their module, editing the same key as Module Preferences. The GitHub token file and directory, Cite config file, this machine and artifacts seat token settings move to Integrations. Modified-setting cards get a little more spacing and a distinct surface (#164).
- Integrations: a **Service connections** card lists configured service targets and discovers a service by URL, when the app runs Substrate's `connections` module. `/api/connections*` is forwarded to Substrate only for routes that module registered; without it the card is hidden (#164).
- The Substrate pin moves to `b928e1e174d4`, which adds opt-in service discovery (`httphost.publish_service`) and the early `connections` module (hollis-labs/substrate#107).

## [0.30.2] - 2026-12-12

- Cite: a page on a live preview opens that page. `https://<name>.<preview domain>/folio/?a=1#b` used to open the preview's root from the chip, the hover card and the record. The reference now keeps the path, query and fragment after the name (`myapp/folio/?a=1#b`); a bare root is unchanged. Live or expired status still comes from the preview's name, and two pages of one preview are two references (#161).
- CI: `desktop-contributions` reads the desk's insets once the padding transition has ended, instead of after a fixed wait (#161).
- Releases: a fix for an older minor line ships from a maintenance branch `maint/X.Y` and is published under npm dist-tag `legacy-X.Y`, so `latest` never moves back (`docs/releasing.md`, #162).

## [0.30.1] - 2026-12-12

- Pull request and commit previews pick a read-only GitHub token by the repository's owner from the new owner-only `surface.github_token_dir` (one file per user or organization, named as it is), so private repositories in several organizations preview at once. An owner with no file there uses `surface.github_token_file`, as before. A rate limit on one token no longer pauses previews that use another. `surface.github_token_file` is now owner-only too: an agent's `settings_set` refuses both (#159).
- MCP: a seat host may send `X-Surface-Auto-Allow: write` for a named caller, and write-level tools then run without an approval card and are logged (`mcp write auto-allowed`). Confirm-level tools still ask every time, and anonymous callers are unchanged. `SURFACE_MCP_AUTO_ALLOW=0` turns it off (#157).
- CI runs on the project's self-hosted runners, and the Substrate pin moves to `df3801dfba6e` (#158).

## [0.30.0] - 2026-12-03

- The desk ships Surface Dark and Surface Light, bundled Inter, shared type roles and a compact shell. Window controls appear in the full-frame corner and desk tabs keep stable module labels.
- The registry adds shared sidebars, contained overlays, record headers, inline editing, timelines, card wells, widgets and code output with copy and maximize controls. The gallery demonstrates the components and the design guide documents adoption.
- Cards carry continuous semantic tone edges. Selected rows use neutral edges, Requests uses compact queue rows, and chart series follow the active palette independently of syntax highlighting. The design guide explains when a card, well, edge or labeled cue fits the underlying data.
- The new Start board shows waiting requests, open marks and saved items. Modules can register Start widgets. Requests anchors actions below scrolling content and groups filtering and navigation in the header. Settings and Cite use the shared sidebar and overlay layouts.
- Chat adopts the shared message, receipt, timeline and composer components. The Vite page plugin recognizes themes imported through symlinked application roots.

- Reusable Go/web module implementations move to `github.com/hollis-labs/manifold-modules/modules/<id>` and its independent release. Existing published Surface versions retain their old packages; consumers of a later SDK without those packages must select explicit collection imports and web sources.
- The full development demo and real-module integration/browser coverage live in an independent `examples` consumer pinned to released dependencies. The root SDK has no collection requirement; its default web build exercises the core page, while `make demo` retains the full demo and root `bin/demo` output.
- Generic generation and Vite source resolution use app-local or explicitly declared external sources rather than discovering optional implementations in the SDK tree. Public protocol compatibility facades remain available; this extraction does not remove those APIs or redesign their wire contracts.

## [0.29.0] - 2026-12-01

- `ModuleWeb.desktop` provides lifecycle-scoped toolbar/canvas contributions and layout reservations. Desktop, overlays, cards and Requests use the same compiled-and-server-selected composition.
- Drop Pad object/tray actions report persistence failures accurately, serialize additions and suppress queued work or feedback from disposed contributions.
- Source style checks support reviewed occurrence-level legacy relocations; new debt remains rejected and inline-style transfers fail closed.

- Module ownership: Align/Drop Pad and Trackers implementations now live with their modules. Align owns the `align` and `proposal` card renderers and the unchanged `droppad.toggle` command/shortcut. Saved `surface.align`, `surface.droppad`, and `surface.trackers` links resolve through explicit module views.
- Developer demos: `surface.workflows` is now registered by the optional Workflows composition. Its Align, Drop Pad, Trackers, and golden workflow tabs remain available. The `workflows/golden-samples` and `cards/align-proposal` demo addresses move out of the generic Components catalogue into that developer view; registry component specimens remain in Components.

- The page installs optional entity-card bodies, reference scanners and Cite templates only from selected modules, with cleanup and stale-callback protection. Core tests use synthetic fixtures; real-module behavior remains in integration coverage.

- Modules contribute Requests sources through `ModuleWeb.requestSources`, with their owning API, cancellation, actions and expanded content. Align proposals and chat approvals move out of the core queue implementation; core cards and queue/navigation protections remain.
- Module manifests own entity-card capabilities and reference parsers; core schemas, validation and resolution use only selected module declarations. Unknown cards retain generic storage fallback.

- Module composition: core-only generation accepts an empty module list, and explicit web entries survive Go-import inference. The page plugin accepts declared local or pinned Go-module web sources, with app dependency resolution and canonical path containment.
- Modules may own fixed-slot Cite previews through `ModuleWeb.citeTemplates`; Ops and Work previews move out of the core template table.
- Release workflow: the gate finds the tag's successful `ci` run by filtering the
  run list itself. GitHub's `status=success` filter had left out the successful
  run on v0.28.9's commit, so the gate refused a release whose CI had passed.

## [0.28.9] - 2026-12-01

- Nanite v0.21.0 (was v0.20.0), with libs `agent/chat` v0.4.0 and Substrate at
  6f985c95 (its BOM moves `agent/chat` to v0.4.0 and adds `agent/acp`; the new
  `httphost.frame_ancestors` key is opt-in). Nanite 0.21 refuses to start when a
  configured hook has no `onError` key: an agent folder that declares hooks needs
  one on each. Surface ships and generates no hook configuration. The surface-desk
  preset pins the same Substrate.
- Test: a steering replay (`core/internal/agent/steer_replay_test.go`, in CI) sends 38 synthetic turns on the Nanite wire and checks each turn's slot, slots, why, route and fired reflexes against a golden file; `-update` rewrites it.

## [0.28.8] - 2026-12-01

- Cards: stacked pop-ups share the stack height, so a long card under another pop-up keeps its header and actions in view (its body scrolls).

- `/api/open/<kind>/<id>` (and so `/o/<kind>/<id>`) takes a reference kind's written forms, such as a GitHub URL, `owner/repo#n` or a repo shortcut, and opens the canonical id, as Cite's resolve does.

- Links to one item (S0.3): a module declares where each kind of its items
  opens (`Manifest.Kinds`: one of its views and that view's arguments), the
  server answers `GET /api/open/<kind>/<id>` (the record window for a kind no
  module declares), and the page opens `/o/<kind>/<id>` on load. A link opens
  the module's registered view: for a note that is today the Notes window on
  that note; single-item views for the core modules come later. Copy link
  writes `/o/` links for in-app kinds and the outside address, as before, for
  a web page, a GitHub pull request or commit, or any object with an outside
  URL. An old `?cite=` link is read and replaced by its `/o/` form, and Back,
  Forward and a page restored from the back/forward cache open the item their
  address names. The SDK's `followOpenTarget` follows only `/o/` links of the
  app and opens only http and https addresses. A page opened on a link shows
  that item and does not open the app's home. Notes
  (`notes.note`), Drafts (`drafts.draft`), Design (`design.job`) and
  Operations (`ops.workstream`) declare their kinds. See
  docs/writing-a-module.md, "Links to one item".
- An app's data directory is private to the user that runs it. At every
  start, whatever the umask, the app walks it and makes every directory 0700
  and every database (with -wal, -shm, -journal), lock file and key file
  0600; other files a module keeps are the module's. Symbolic links inside
  the data directory are not followed: their targets keep their modes and
  each link is named in a warning (a data directory that is itself a link is
  followed). A path the app cannot tighten stops the start with one error: the
  first few paths, a count of the rest, and the fix (or that the file system
  is read-only). `SURFACE_ALLOW_LOOSE_DATA_DIR=1` starts anyway. See
  docs/architecture.md#data.
  **What deployers see on upgrade:** an install made with the usual umask (a 0755
  or 0775 data directory, 0644 databases) starts normally and logs one
  `data path was readable by others than its owner; made private` warning per
  path it tightened, once. Nothing to do. Only a path owned by another user, or a
  read-only file system, stops the start, with the paths and what to do.
- A module's page entry (surface.yaml's `web:`, `generate.Module.Web`) that
  starts with "@" is imported exactly as written, as a package specifier; before,
  only `@surface/modules/<id>` was, and any other value was read as a path from
  the repository root.
- `generate.Normalize` (the checks and defaults `Generate` applies first) and
  `generate.ModulePath` are exported, and `surface generate` uses them instead of
  its own copies, so the command and the library cannot disagree about an app id,
  auth, a module id or the default address.
- `generate.Generate` refuses a menu item in a group the menu does not declare, a
  group whose parent it does not declare, and groups whose parents make a cycle.
  A declared menu replaces the page's built-in groups (`workspace`, `system`, ...),
  so those ids must be declared too to be used.
- A declared menu is the whole menu (the Surface/ADE Designer's decision): a view
  the app does not place, and whose `View.Group` names no group the app declares,
  is no longer put at the top level. It keeps its "Open" command in the palette;
  the menu editor lists it under "Not in the menu", where the person can place it;
  and in developer mode the menu shows it in a last group, "Unplaced". A module's
  registered groups are not added to a declared menu, and its items go only into
  declared groups. Apps that declare no menu are unchanged.
- One menu entry per view: when two layers give the same view an entry, only the
  higher layer's stays (the person's, then the app's, a module's item, the view's
  hint). In a declared menu the menu's own Settings and Layouts entries give way to
  an item the app places for the same view (they appeared twice).
- In a declared menu, a pin with no args whose view the menu already shows (as
  an item, the Home entry or the menu's own Settings and Layouts) is left out: one
  entry per view. A pin with args, which opens a particular place in the view,
  stays, and so does a pin for a view whose item is hidden (then the pin is its
  only entry). The page's default pins, without a declared menu, are unchanged.
- The menu editor names groups by title and icon, never by id: the top level is
  "Top level", and a title two groups share shows its parent ("Tools › Advanced").
- The menu editor saves only the person's changes over the app's menu
  (`surface.nav_config` with `version: 2`) instead of a snapshot of the whole
  menu, so a later change to the app's menu reaches every item they did not touch.
  A snapshot saved by the older editor is read, and saved once, as the changes it
  makes to the present menu: a group the person made, a group's order or parent,
  an item's group (while that group exists), its order and its visibility. Titles
  and icons in a snapshot are dropped (that editor could not rename, so a
  difference is the app's), as are groups the snapshot copied from the page's
  defaults and views the old fallback had put at the top level.
- The core's workflow samples view (`surface.workflows`) is titled "Workflow
  samples" and is developer-only, like the Components gallery: with developer mode
  off it is not in the menu, its pins or the palette, and it still opens by
  command and link. Its default pin is labelled "Workflow samples". The workflows
  module's own view keeps the title "Workflows", so the two are no longer two
  "Workflows" entries.
- With developer mode off, the palette also leaves out the commands of a module
  whose views are all developer-only ("Terminal: open" as well as "Open Terminal"
  when the app lists `terminal` in `meta.devOnly`). They still run by shortcut,
  by name and from the agent.
- The surface-desk preset renders `web/src/generated/<app>.ts` with `meta`, as
  `surface generate` writes it from this release, and its `src/main.tsx` passes
  `meta` to `mountPage`.

## [0.28.7] - 2026-12-01

- Fix: the Requests window asks only the sources the app has. Seat approvals are the chat
  module's and proposals the align module's; an app without one (Gatecrasher composes
  only approvals) no longer asks for it, so it no longer shows "Could not load Seat
  approvals, Align" after every refresh, and its Proposals filter is not offered. A
  source the app does have that fails (a 5xx, the network, a 404 from it) is still
  reported.
- Fix: a long card can be answered and closed wherever it opens. Gatecrasher review
  batches of 20 items ran off the screen with no scroll, and the card in the middle of the
  screen could not be closed.
  - `card-frame` (registry): where a container sets `--card-max-h`, a card stops there,
    its header and actions stay in view and its body scrolls. The modal, the pop-ups,
    the agent panel's dock and the Requests window's focus, Work-through and By-agent
    panes set it (Requests measures the room left in its pane). Gallery specimen
    `cards/card-frame-bounded`.
  - The modal card (one its sender waits on) has a visible close (X), closes with Esc and
    with a click outside, and gives focus back to what had it. Closing answers nothing:
    the card stays pending, in Requests. Each closed card stays closed for the page
    (closing the second one no longer brought the first back).
  - Pop-up cards that ask for an answer have a close (X) and close with Esc, answering
    nothing. The Approvals module's own cards (`approvals.review`, `approvals.secret`)
    count as asking: they pop up until answered or closed instead of timing out like a
    notice, and one its sender waits on takes the middle of the screen.
  - `approvals.review`: one compact row per item (title, Approve/Reject, Edit); flags and
    the decision under it; facts and summary fold behind each row's chevron and the
    field editor behind Edit; filters fold behind Filter. Approve all, Reject all and
    Submit sit in the card's footer. Tier and item count moved from the header badges
    to the details line.
  - Requests' Work-through no longer runs wider than a phone screen.
  - `npm run test:card-modal` (in CI) checks a 20-item batch in the modal, the pop-up and
    Requests' focus and Work-through views at 1280x720 and 390x844, dark and light: the
    header and Submit are in view and the body scrolls; Esc, the X and a click outside
    close it, focus returns, and the card is still pending.
- Agent: local Nanite seats are covered end to end. A seat's own `.mcp.json` servers
  run in-process (its tools are in the seat's catalog only, as `mcp__<server>__<tool>`),
  a `kind: stable` seat (`lifetime: on-demand`, `seat_id`) opens and answers like an
  embedded one, and a stable seat set up wrong is listed with agentdir's reason and not
  opened. A seat tool that asks first is answered in chat through the conversation's
  approval request, as the embedded agent's are; denied, it does not run. Each run in
  the run log now names its agent (`agent`: the app's name or `seat.<id>`; new
  `agent_runs.agent` column), `GET /api/agent/runs?agent=seat.<id>` keeps one agent's,
  `GET /api/agent/seats` gives each seat's `usage` (turns and tokens), and the agent
  inspector's Usage & Runs list marks a seat's runs. Seats stay off unless a seats
  folder is configured.

## [0.28.6] - 2026-12-01

- With sign-in on, `GET /api/version` answers without a credential, like
  `/healthz`: the build's version, revision, Surface versions, theme hash and
  asset status, no secret. A tool that only reads versions (the App Manager)
  no longer needs `<app>.read`, which also reads all of the app's data. Every
  other `/api` route still needs sign-in.

- Agent: per-turn tool allowlists are enforced for the embedded agent and local
  Nanite seats. The owner pins a saved context to a conversation, and its
  `tools_only` becomes that conversation's Nanite tool policy from the next turn:
  tools outside it are not offered, and a call to one is denied. `card_ask` stays
  allowed, beside Nanite's `ask_user` and `return_result`. Activation is API-only
  for now: conversation-scope pins until unpinned, kept across restarts, through
  the owner-only `POST /api/agent/contexts/pin`, `DELETE /api/agent/contexts/pin/{id}`
  and `GET /api/agent/contexts/active` (migration `0002_pins.sql`); there is no UI.
  A restriction that cannot be confirmed refuses the turn with `context_not_applied`,
  and nothing is sent to the agent. Deleting a pinned context answers 409
  `context_pinned` unless the owner forces it, which removes its pins. Nothing
  changes until a context is pinned.

## [0.28.5] - 2026-12-01

- Approvals: Gatecrasher review batches (gate v1 `type: "review"` cards) are shown as
  the module's own card, `approvals.review`: a header (risk, tier, source, kind, who
  asked, summary, expiry) and the items, each approved or rejected on its own, an
  approved one optionally with its proposed `fields` edited (checkbox, number, text or
  comma list by the value's type), with Approve all / Reject all and, for large batches,
  filters by flag and by decision. Critical ones ask for the phrase at confirm. The
  answer (`data.items`) is checked against the item ids and field keys kept from
  Gatecrasher's card (new `items` column, migration `0002_review_items.sql`); one that
  does not fit is not sent, the owner is told and the review is shown again. Dismissing
  denies every item. The receipt counts approved, edited and rejected.
- Approvals: every card the module shows carries `gate: {tier, source, kind}` in its
  payload. The Requests window filters Gatecrasher approvals by tier, source and kind
  (shown only when there are any), counts `approvals.review` as an approval, and its
  Approve all never answers a review batch or a critical Gatecrasher approval.
- Approvals: with the `url` / `key_file` settings empty, the module uses
  `SURFACE_APPROVALS_URL` / `SURFACE_APPROVALS_KEY_FILE` from the environment (read at
  the moment of use, checked the same way), for an app that embeds Surface.
- The page sdk's `ModuleCard` gains `outcome` (read only), so a module's card can draw
  what it was answered with.
- Agent chat has no default seat host. `chat.url` and `chat.key_file` used to
  default to a loopback seat host and a token file path, so any copy of an app
  on a machine running a seat host (a demo, a test run) reached it with its
  token. Both are now empty: chat says it is not configured until the app sets
  them. Deployers: set `chat.url` and `chat.key_file` explicitly before
  upgrading.
- Cite's server side (`cite_resolve`, `GET /api/cite/resolve` and `/api/cite/record`)
  reads pull requests and commits in the forms the page reads: `owner/repo#N`,
  `owner/repo@sha`, GitHub, GitLab and Codeberg pull request and commit URLs, and
  `name#N` for a repository in the Cite config's `repo_shortcuts`. Each answers
  under the id as written. A form still not understood is answered as
  unsupported with the form to use ("Write it as github:owner/repo#N.").
  `module.RefKind` gains two optional fields for this, `Normalize` and `Form`;
  a module written against the old contract compiles unchanged.
- The app generator is a library, `github.com/hollis-labs/surface/generate`:
  `generate.Generate` writes an app's files from an explicit, already resolved
  module list. `surface generate` reads surface.yaml, resolves the modules as
  before and calls it; its output is unchanged apart from the next item.
- `web/src/generated/<app>.ts` also exports `meta` (`AppMeta` in the page sdk):
  the app's home view, menu declaration and developer-only views. surface.yaml
  declares none of them yet, so it is `{ home: null, menu: null, devOnly: [] }`,
  and the page does not read it yet.
- The page builds the desk menu from the app's `meta` (`mountPage({ ..., meta })`):
  the app's groups, its placement of each view (group, order, hidden, title) and
  its pins replace the page's default groups, placement and pins; without a
  declaration the defaults apply as before. A module may suggest a view's group
  with `View.Group`; the app's declaration wins. The person's arrangement from
  Settings → Navigation & Menu stays on top.
- `meta.home` opens on a desk that starts empty (once per page load), and the
  menu gains a Home entry.
- Developer-only views (`meta.devOnly`, or `View.DevOnly`) are left out of the
  menu, its pins and the palette unless `surface.developer_mode` is on. They still
  open by command, from the agent, the API and a link. The Components gallery
  (`surface.gallery`) is developer-only: with developer mode off it is no longer
  in the menu, its first pin or the palette.
- Fix: the menu manager's arrangement (`surface.nav_config`) is a declared core
  setting (an owner-only object), stored in the app's database, so it follows the
  person to another browser; before, the server refused it and the page kept it
  in that browser's localStorage only, silently. An arrangement a browser kept
  that way is sent to the server once. A failed save is shown in the editor, and
  the editor lists the same views as the menu (it listed views not in the menu).
## [0.28.4] - 2026-12-01

- An agent can no longer change an owner-only setting declared outside a
  module's manifest (security). `settings_set` asked only module manifests
  whether a setting is the owner's, so `agent.bindings` (which agent folder
  each module uses) was open to the agent itself. The settings store now
  answers for every declared scope.

## [0.28.3] - 2026-12-01

- agent.json's optional `system` text stays in the system prompt, in Nanite's
  `context` slot after the agent's context files, instead of going in the turn
  as 0.28.2 had it (#115). When `system` is set, Nanite labels each entry in the
  context block, so the prompt shows `### file/standing.md` and
  `### surface/system` headings.
- Live Browser can serve the implicit owner of an app with auth off, when the
  deployer opts in with `SURFACE_BROWSERLIVE_ALLOW_UNAUTHENTICATED_OWNER=1`
  (see docs/browser-live.md for when that is safe). Without it, and in any app
  with sign-in, nothing changes: the signed-in owner is required, and the
  same-origin and lease checks always apply.

## [0.28.2] - 2026-12-01

- The Surface shell bridge v1 and native Browser views (#111): the Browser
  detects a compatible native host and, on the owner's explicit action, opens
  native tabs, places or hides their overlays, and follows native tab focus.
  Browser settings choose the preferred helper and the web fallback.
- An owner-only Live Browser window (#112): an owner signed in through Identity
  watches an agent's live browser and explicitly takes or releases control.
  The server proxies the service with an operator credential read from a
  private file; see docs/browser-live.md. Off unless configured.
- docs/model-calls.md lists the allowed single-shot model calls outside
  Nanite, and a CI check fails on a call not listed (#113). No behaviour
  change.
- Files also refuses sign-in files (security): under a dot-directory,
  `auth.json` and `auth-*`, `auth_*`, `auth.*` JSON, `auth.toml`, `auth.yaml`,
  and any name with "oauth" in it (`~/.codex/auth.json`,
  `~/.gemini/oauth_creds.json`), and the desktop keyrings
  (`~/.local/share/keyrings`). A test checks every guard pattern is valid, since
  an invalid one never matches.
- Nanite is now v0.20.0 and substrate 147f32dc. The embedded agent's behaviour is
  unchanged (Surface already used steer and chat v0.2.0).
- The agent's per-turn context (what is in front, the slot, notes, top of mind)
  now goes in the turn through Nanite's `user_context` slot instead of the
  system prompt, so the system prompt stays the same from turn to turn and the
  prompt cache holds. agent.json's optional `system` text now goes in the turn
  too. The app agent and local seats both do this.

## [0.28.1] - 2026-12-01

- Cite reads a path written with this machine's name (`<machine>:/path`) as it
  reads the bare path: from Files' places first, and from the artifacts
  service only when no place holds it. On the storage machine the service was
  asked first, and its "not found" for a file in a place came back as a chip
  saying "not found".
- List every registry item `@hollis-labs/surface-page` draws with in its
  `registry-items.json`, the gallery's too. 0.28.0 left the gallery's items
  out, so `surface-ui add --for @hollis-labs/surface-page` and `sync` did not
  add diff-view and an app showing the gallery failed to build. pack-check now
  fails when an output imports an unlisted item, and bundles the page,
  sdk and gallery with only the `--for` items installed.
- Files refuses more credentials (security). The guard now also refuses a key
  named for what it is (`*-key`, `*_key` with no extension, such as
  `~/.config/basalisk/agent-key`), a dotfile named for credentials
  (`~/.claude/.credentials.json`, `~/.git-credentials`), a file or folder named
  for a token, secret or credential anywhere under a dot-directory
  (`~/.config/gcloud/application_default_credentials.json`,
  `legacy_credentials/`), and the whole of `~/.config/gcloud` and
  `~/.config/gh` (gh keeps its token in `hosts.yml`). Previews, the files agent
  tools and Cite path previews all go through it. Prose such as
  `notes/credentials-howto.md`, and Claude's own settings and skills, stay
  readable.

## [0.28.0] - 2026-12-01

- Cite's shared values live in one **Cite config file**, never in code. The setting
  `surface.cite_config_file` names it, so apps can share one file or keep their own. It holds
  `repo_shortcuts`, `machines` (names with aliases), `artifacts_url`, `storage_machine` and
  `preview_domain`. YAML or JSON; the format is in `docs/writing-a-module.md`. It is read again
  when the file or the setting changes, with no restart. The page is told, and text already shown
  is read again. A missing, unreadable or broken file is logged once and Cite runs without it.
  Per app there are only `surface.this_machine` and the token files.
- Fix the Workflows view's Align and Drop Pad tabs (and the core Align views):
  they asked the hosting module's API, so as core views they requested
  `/api/m/surface/proposals` and `/api/m/surface/droppads`, got 404 and showed
  "404 Not Found". The Align workbench now always asks the align module. A
  browser check (`npm run test:align-endpoints`) covers both windows at 1280
  and 390.
- The actions menu says what each action does to what. **Download** gets the original bytes and is
  offered only for a file: through Files, or the file's own link on the artifacts service
  (`RefEntity.Download`). **Export as Markdown** is what is shown, as a Markdown file. It was the
  old Download's fallback for everything that is not a file. For a file, **Copy reference** copies
  the reference (machine, path, cited lines) and **Copy text** copies its text. The menu used to
  say Copy id and Copy.
- **Publish to artifacts…** sends a file Files reads, here or on a remote place, to the artifacts
  service as this app's seat (the new `surface.artifacts_token_file` setting). Before anything is
  sent, a dialog says exactly what and where: the file as `machine:/path` with its size, the
  service, the seat, and the artifact id it becomes. Afterwards it shows the artifact as a
  reference that opens it. The file goes with where it came from (`source_host`,
  `source_path`). One regular file, up to 16 MB. The command is `files.publish` (`dry_run` plans
  only), and modules get `module.Artifacts.Seat` and `Publish`.

- Cite previews files. The card's visual shows a file's first lines, or the cited lines numbered
  and marked (▌) with a line before them and a last line that says what is not shown. An image
  shows its thumbnail, through Files' raw route or the artifacts service. The drawer shows the cited
  lines first, then the file, or the image at full size. A file reference carries its cited lines in
  its id (`/data/a.go#L12-20`), so each citation is previewed at its own lines, and the chip says
  them (`a.go:12-20`). The card's foot says when the shown text was read ("read 20s ago") beside when
  the file changed. A remote place's text is read only when the drawer opens, not for every chip.
  New in the module contract: `RefEntity.Preview` (`module.RefPreview`) and `module.LineRange`.

- Cite resolves through the artifacts service, named in the Cite config file (`artifacts_url`,
  `storage_machine`, `preview_domain`), and `module.ArtifactsOf(h)` for modules.
  `artifact:<id>` and the service's own `/a/…` and `/fs/…` links are Artifact references, with the
  title, version (and whether a newer one exists), path, the first lines of text, and the text or
  file list in the drawer. A path on the storage machine resolves through the service, and Files'
  places are asked when the service does not serve it. A bare path does so only when this machine
  is the storage machine. An address under the preview domain is a Live preview reference: live or
  expired, who registered it and what it serves, with nothing fetched from it. Moved paths are the
  service's to map, so neither storage root is special here.
- File references name their machine: `<machine>:/absolute/path`, with an optional `:line`,
  `:line:col` or `:start-end`, letters of any script, and spaces inside backticks. The new
  Cite config file's `machines` (names with aliases) and the setting
  `surface.this_machine` say which machines exist and which one the app runs on, and
  `module.MachinesOf(h)` gives them to a module. An alias is read as its machine, so the same path
  on two machines is two references. Files reads this machine's paths in its places, and another
  machine's through a remote place on it. It never reads the path of a machine the settings do not
  list. The chip names the machine and the cited lines (`worker-2:report.md:10-20`), and the card
  shows the machine and the full path. The cited line or range now survives Markdown rendering.
- `GET /api/cite/resolve` also takes one `id=` per id, so a file name with a comma stays whole.
  The page uses it.

- Cite says why a reference cannot be shown instead of calling it "not found". A module answers
  `module.Unavailable` with a reason (`outside`, `refused`, `unreadable`, `unreachable`,
  `unsupported`); the chip's accessible name, the hover card and the drawer say it. Files uses it
  for paths outside every place, credential-like files, unreadable files, unknown remote places and
  a remote host that does not answer (before, the last was dropped and showed as missing). GitLab
  and Gitea references are answered as unsupported, not missing, and an id that does not match its
  kind's form is unsupported too.
- Bare `name#41` pull request shortcuts come from the Cite config file's `repo_shortcuts`
  (`owner/name` entries) instead of a hard-coded organisation and repository list. Empty, the
  default, reads only `owner/name#41` and links. Set it to keep the shortcuts you use.
- A reference regression set (`web/src/cite/core/regression.test.ts`) and a browser check of each
  outcome (`npm run test:cite-states`, after `make demo`).

## [0.27.8] - 2026-11-30

- Gallery specimens have addresses, and one can be drawn on a page of its
  own from the published packages. Every specimen has a stable id,
  `<section>/<name>` (`controls/button-outline`, `cards/card-approval-open`),
  written to the DOM as `data-gallery-specimen`. `@hollis-labs/surface-page/gallery`
  now also exports the catalogue, `SPECIMENS` (id, section, item, variant,
  state, title) and `specimenById`; `GALLERY_SECTIONS` and `GALLERY_PALETTES`;
  `InPalette`, `Section` and `Specimen` (which now takes the `id`);
  `SpecimenView`, one specimen alone at the width it is given; and
  `mountSpecimen(root)`, the page of one specimen,
  `?specimen=<id>&palette=<id>&theme=light|dark&type=mixed|mono`, which tells a
  page that frames it the specimen's height. An app builds that page with a
  three-line entry (registry/README.md, "One specimen on its own page"); it
  needs every registry item installed (`surface-ui add --all`). In this
  repository it is `gallery.html?specimen=<id>`. The ids are kept in
  `web/src/gallery/specimen-ids.json`: renaming or removing one is a change to a
  published address. `npm run test:gallery-specimens` checks that every id is
  drawn once and alone; `npm run pack-check` builds the page in an app from the
  tarballs and frames it at 390 and 1280, in two palettes and both modes.
- Agent chat on the busy wire (libs agent/chat v0.4.0). A run ends at the
  agent's reply, so the composer is free while background work goes on; that
  work is one quiet line above the composer ("2 background tasks running"),
  whose labels are a click away. A turn the agent takes by itself is drawn as
  its own run, with no owner message and "Started by {seat}: {why}". Where the
  host offers it (capabilities.steer), Send now (Cmd/Ctrl+Enter, a control
  beside Send, and on each queued message) puts a message into the running
  run without stopping it; Enter still queues. In @hollis-labs/surface-chat:
  `trySend(text, {now: true})`, `state.steer`, `state.background` and
  `state.agentRuns`.

## [0.27.7] - 2026-11-30

- Add the registry item `diff-view`: a unified diff of one or more text files
  (`npx surface-ui add diff-view`). `DiffView` takes `files: DiffFile[]`, each a
  path (and `oldPath` for a move), a status (`added`, `modified`, `removed`,
  `moved`), an optional `note` (a caption under its header) and hunks as a
  unified diff's `@@` headers give them, with lines of `op` `context`, `add` or
  `remove`, their text, their old and new numbers and `noNewline` for a last
  line with no line break. It draws no surface, border or scroller of its own:
  a `DialogBody`, a `Card` or the page holds and scrolls it, and files are
  separated by spacing and a hairline. Each file's header is one row: an icon
  (success for added, destructive for removed, neutral otherwise), the path in
  monospace (old → new for a move) shortened in the middle so the file name
  stays whole, the status as a word, and +added −removed. Added and removed
  lines have a faint tint; their +/− and line number carry the state in the
  tone colour, and the +/− reads "Added line" or "Removed line" to assistive
  tech. Unchanged lines the hunks leave out are one quiet line ("12 unchanged
  lines"); `oldLineCount` or `newLineCount` lets it count those after the last
  hunk. Long lines wrap under the line's text. In a narrow container the gutter
  is one number column. Numbers, markers and the quiet rows are not copied
  with the code. A binary or too-large file is one muted line.
  `parseUnifiedDiff(text)` turns `git diff` or `diff -u` text into the same
  `DiffFile[]`. The gallery's Display tab shows every case on the page, in a
  Card, in a narrow container and in a dialog, and `npm run test:diff-view` (in
  CI) checks them at 1280 and 390, in light and dark, including the text's
  contrast on its tinted rows.

## [0.27.6] - 2026-11-30

- Scaffold `surface-desk` apps in the layout every Surface app uses.
  `cmd/<app>/surface.yaml` names the app and its modules. The wiring
  `go tool surface generate` writes from it is rendered beside it, and so is
  the page's module list (`web/src/generated/<app>.ts`). A module's views
  move to `modules/<id>/web/index.tsx`. The Makefile's `check` and CI now run
  `generate-check` (the wiring is current and committed) and `ui-verify`.
  `make setup` regenerates the wiring. The binary builds to `bin/<app>`, and
  the page builds into `cmd/<app>/webui/dist`. Manifold finds the app, and a
  fresh render passes `make check`. The hand-wired root `main.go`, `webui/`
  and `src/modules/` are gone. A desk app no longer renders `agents/`,
  `internal/agentdir` or the start-time agent-directory resolver: nothing in
  the app read them.
- Keep `webui/dist/.gitkeep` in a fresh desk app: `.gitignore` no longer
  ignores every `dist/` directory, so `git add -A` keeps the file `go:embed`
  needs. It now ignores `src/generated/surface-modules.css`, which holds this
  machine's path, and the stylesheet imports it so the views of Surface's own
  modules get their classes.
- Pin the presets to this release. `surface_version` defaults to the release (it
  was 0.1.0), and `scripts/version.mjs` moves it with every release, and a desk app's `go.mod` requires the Substrate and Go this
  repository uses, with `surface` and `substrate` as Go tools. A test fails
  when a release moves Surface's version or its Substrate without the
  presets.
- Fix `surface generate` for a `surface.yaml` beside `go.mod`: `main.go`
  imported `<module>/./webui`, which Go rejects. `surface build` also builds
  the page with a `vite.config.ts` at the repository root when there is no
  `web/vite.config.ts`.
- Name the "Open in new window" icon `square-arrow-up-right-exit` in
  `docs/writing-a-module.md`. lucide 1.x dropped `square-arrow-out-up-right`
  from the names `<Icon name>` looks up.
- Make queued chat messages explain themselves. The composer is busy from the
  moment a send is accepted, so a second message sent at once queues instead
  of being refused. One line beside the queue says why its messages wait
  (the seat is working; another window has the input; the seat is still
  finishing; the seat host is not answering), with Retry when a send was
  refused, or Take over when another window has the input. Each queued chip shows its whole text in a tooltip and can be
  edited (back into the composer, before any draft) or removed, from the
  pointer (over the chip's end, moving nothing), the keyboard, or a menu in a
  narrow composer. The placeholder says
  what Enter does. Two chat windows (or tabs) on one session share one draft
  as it is typed. In @hollis-labs/surface-chat: `trySend` says why a send
  failed, and `sessionDraft` is the shared draft.

## [0.27.5] - 2026-11-30

- Let an agent revise or withdraw a question it asked with hold (card_ask
  hold: true, a batch, or the Cards window) while it waits for the answer.
  A held card was marked abandoned as soon as it was shown, so card_update
  refused it ("the card is no longer open") and agents asked again with a
  duplicate card; ending it did nothing while saying it had. A card with a
  final answer, or withdrawn, is still not changed. A question past its
  expiry still takes a late answer, so it can still be revised too.
- Agent chat: the roster keeps a width only when the owner resizes it; a
  window keeps its roster scope across remounts and reloads; consecutive text
  parts of one message draw as one text, so a reference or bold span cut
  across parts renders; each Make lead button names its agent.
- The taste guide (docs/taste.md) is the 30 November design direction, with a
  Status section listing what is not built yet.

## [0.27.4] - 2026-11-30

- Keep a chat message queued while the agent works until it is sent. Bringing
  another window to the front, closing the chat window or reloading the page
  no longer drops it: it still goes, once, when the run ends. The queue is
  kept in the browser (`localQueueStorage` in @hollis-labs/surface-chat); every
  tab of the app shows the same queue and sends each message once. A browser
  check (`npm run test:chat-queue`) covers it at 1280 and 390.
- Show the desk menu's fixed entries (Visual Alignment, Native Trackers, Usage
  Monitor and the core previews) only when the app serves their view. An app
  mounting a subset of the modules no longer offers a window that cannot open.

## [0.27.3] - 2026-11-30

- Add DialogBody: the part of a dialog that scrolls, between a header and
  footer that stay in view. With a body, a dialog opens on its title at the
  top; the title is never a Tab stop and draws no ring, and an overflowing
  body is a named, keyboard-scrollable region. The header leaves room for the
  close button. Dialogs without a body scroll as before. A gallery specimen
  and a keyboard check cover desk and window scope at 1280 and 390, light and
  dark.

## [0.27.2] - 2026-11-30

- Align Item text to the start when the Item renders as a button. A wrapping
  title used to centre while its description stayed left. The rendered audit
  now fails on centred text inside an Item row.
- Fix floating a window on a tiled desk blanking the whole page, which stayed
  blank after reload. The desk's full-frame view also placed the floated
  window in the tiling, and the window manager refused a model with the window
  twice. A floated window is now drawn only as a float, over the newest tiled
  module. The window manager draws a window placed twice once instead of
  failing, and an arrangement that cannot be drawn shows a "Reset arrangement"
  action instead of a blank page. A compiled-demo CI check floats and docks
  focused, background and same-module windows with two and seven windows, at
  wide and narrow sizes, across reloads.

## [0.27.1] - 2026-11-30

- Make Workbench use library-to-editor navigation in narrow windows while
  preserving the selected agent and unsaved draft. Wide windows keep the
  library and editor side by side; nested editor panes stack at narrow widths.
  Switching away from a dirty agent asks before discarding its edits. Focus
  moves to the visible pane when resizing hides the focused control.
- Keep Workbench tabs on one scrolling row and reveal keyboard-focused tabs.
  A compiled-demo CI check covers all ten tabs, draft retention, navigation
  focus and narrow floating windows.

## [0.27.0] - 2026-11-30

- Add agency, division and cell scopes and agent-kind filtering to the chat
  roster. The manager adapts to narrow windows, preserves selection and name
  drafts across resizing, and confirms destructive actions. Each window keeps
  its own scope; an open conversation stays in place with an outside-scope cue.
  Cell leads precede pins, and hosts without structure support retain the
  existing roster. Refresh rereads the structure as well as the seats.
- Proxy the seat host's exact structure methods and paths and declare
  `chat.hidden_kinds` (default `worker`) and `chat.roster_scope` (default `all`).
  Structure storage remains with the seat host; this adds no Surface database
  migration. The structure controls require the companion seat-host API.
- Preserve complete references and labelled links when copying chat text,
  including surrounding text, code blocks and selected form values. Reference
  chips expose lookup/error state through their accessible names.

## [0.26.0] - 2026-11-30

- Promote the 0.26.0-rc.1 GUI release after published-package, generated-app,
  consumer compatibility and Basalisk canary validation. Shared roles and view
  primitives, style-drift gates, interaction repairs, registry copies and the
  consumed-theme manifest retain the accepted RC implementation.
- Add an optional server-configured MCP write window with exact caller/tool
  lists and an absolute expiry checked on every call. It is disabled by default;
  anonymous writes and confirm-level tools retain their existing approval rules.
  The window creates no persistent grant. See the README for its trusted-endpoint
  boundary and configuration requirements.

## [0.26.0-rc.1] - 2026-11-29

- Shared semantic typography with a 13px window-body default, seven named roles,
  document Markdown sizing, all-mono support and text scaling. Compact controls,
  status and risk badges, view headers/toolbars, dense items and composition helpers
  replace local styling across Ops, Usage, Registry, Chat and the desk.
- Window-scoped dialogs and sheets preserve sibling interaction, keyboard focus,
  nested and overlapping overlays, and caller refs. Inline cards retain failed
  responses and offer an explicit retry without reporting success prematurely.
- Requests uses the owning card/approval and Align contracts. Chat queues survive
  layout and session navigation, share one sender across windows, and retain run
  completion signals while a send is pending. Drop Pad editing keys, failed-action
  feedback, context attachment and System file preview use supported behavior.
- Source and rendered style checks fail on new debt and require removed allowances
  to shrink. CI audits populated gallery fixtures at 1280 and 390 in two palettes;
  scaffold builds require registry-copy verification before compiling assets.
- `/api/version` and Settings disclose app revision/dirty state, Surface Go/page
  versions and the consumed theme hash. The published Vite plugin emits the same
  page manifest. Terminal type follows the shared body role and hides duplicate
  third-party scrollbars. Substrate compatibility advances to `786189ce2e4c` with
  ui-go 0.5.0, plugin-mcp 0.10.0 and auth 0.4.0.
- Adds the Building a view guide and real kit specimens. Remaining module style
  debt stays visible; roster and pipeline activation are separate work.

## [0.25.1] - 2026-11-29

- **Agent chat and side panel polish.** The session header is one 40px row (`@container/head`): a fixed leading
  slot (hide/show the seats in a wide window, back to the seats below 560px), the seat's name first so its left edge
  never shifts across sessions, `/` and the session title (omitted on untitled continuity seats), the state badge,
  and a `Start` button beside stopped or crashed states. On the right: runtime, the usage meter (context bar and
  price at API rates, with the subscription window joining inline from 75% used and full breakdown on hover/focus),
  the `asks`/`auto` toggle, search, and the session actions menu (`Open in its own window` first, destructive last;
  the app's own local seats get only `Open in its own window` and `Rename session`). Assistant turns in both the
  Agent chat window and `AgentPanel` use `Message` `variant="flat"` (`card` remains the default), and the thread,
  search bar, activity line, and composer share one centred 58rem column.
- **Drop Pad polish and reference alignment.** Three visibility states: `hidden` (nothing on the desk; the default
  on a fresh profile), `minimised` (floating puck or docked edge tab), and `open`. The top bar button and
  `Ctrl+Alt+D` (`droppad.toggle`) hide everything when the pad is open or minimised, and open the full pad (moving
  keyboard focus into it) when hidden; while hidden, the top bar button shows an item count badge and takes drops
  during a drag. The pad's own `–` button and `Esc` inside the pad minimise to the puck/tab. Drawn coordinates clamp
  to measured desk and element bounds (8px clear of edges) without mutating the saved anchor position. The pad and
  drawer use opaque layered surfaces with a 10px top-edge shadow on the drawer, a concentric-ring and crosshair
  target pattern that lights in the accent on carry, kind-specific item icons (`file`, the reference kind's cite
  icon, `link-2`, `text-align-start`), and a docked strip inside the desk canvas between the windows and the agent
  panel.

## [0.25.0] - 2026-11-28

- Git previews use only the `surface.github_token_file` token (no `GITHUB_TOKEN`/`GH_TOKEN` from the server's
  environment); without one, previews are of public repositories.

- Upgrade the embedded Nanite runtime to v0.19.0, providing durable per-turn tool-policy
  support for the context integration. Surface context activation and enforcement came in a later release.

- **Agent chat: usage at API prices, and subscription windows.** The session usage strip shows what its tokens
  would have cost at API rates, priced per model from llm-gateway's catalog (models.dev prices), and its
  runtime's subscription window from usage-monitor (for example "Claude max weekly 4% used · this seat ~25% of
  seat use"; the share is an estimate over the seat host's own use). Seat details show the last 7 days.
  Routes `GET /api/m/chat/usage/sessions/{id}`, `/usage/seats?since=`, `/usage/subscriptions`; settings
  `chat.gateway_key_file` (llm-gateway.models.read) and `chat.usage_monitor_key_file` (usage-monitor.read), off
  until set. Needs seat-host with per-model usage (`GET /usage`).

- **Pipeline client foundation:** generated shared wire types, an independent decision store with SSE
  replay and retention recovery, log-only feedback transport, and completion/focus GET fallback.
  Chat completion callbacks preserve the original timestamp without reannouncing history.
  Decision chips and context enforcement remain separate integration work.
- Saved owner Context definitions: revision-checked CRUD, transactional backups,
  history reads, and agent authoring tools that require fresh owner approval.
  This is the authoring backend; context activation and hard tool enforcement
  came in a later release.
- **Seat-host proxy:** browser requests now use an explicit route and method allowlist. Existing chat,
  session and approval operations remain available; policy writes, replays and unknown endpoints are refused.
- **Chat correlation:** text items retain their wire run, message and part identities across history and
  reconnects. Message-level annotations can select the last text part without matching answer text.
- **Approve for this session.** An MCP caller that names its session (`X-Surface-Reply-To`) is offered "Allow
  for this session" on the bridge's approval card; the answer lets that session's calls of the tool through and
  no other session's. The Agent chat approvals queue's "for the session" uses it when offered.
- **Seat display names reach the agents.** Renaming a seat in the Agent chat tells its host: the seat host
  (`PATCH /seats/{seat}`) or the app for its own Nanite seats (`PATCH /api/agent/seats/{seat}`). Cards name the
  agent so, and the agent is told what the owner calls it.
- **A dev copy gets its own sessions' cards.** Chat setting `chat.surface_mcp_url`: new seat-host sessions opened
  from this app send their cards and tool calls to that MCP endpoint (loopback only).
- Test: the late-answer poll waits up to 20 s (it failed once at 5 s under CI load).
- **Top bar: every control is an icon button** with a name, a tooltip (and its shortcut) and the same 24px target
  (`web/src/desk/BarButton.tsx`). The theme picker is one icon beside the menu, the tile toggle is one icon, and the
  clock is gone. A button beside the agent panel's opens the Agent chat when the chat module is in the app.
- **Window tabs have a close button**, in a slot every tab keeps, so a tab's width never changes.
  `surface.window_tabs`: `always`, `auto` (the bar shows how many windows are open; the tabs appear while the pointer
  or the keyboard is in them) or `never`.
- **The top bar can stay out of sight.** `surface.top_bar`: `show`, `auto` (slides in while the pointer is at the top
  edge) or `hide`. `ctrl+alt+h` (the page command `bar.toggle`) shows and hides it. While it is hidden, a line on the
  top edge says something needs the owner. A narrow screen always shows the bar. `AppFrame` takes `barFloating` and
  `barShown`.
- **The page behind the desk no longer scrolls or bounces** with a trackpad gesture (`registry/theme/surface.css`).
- **Agent chat: the roster column can be resized** (176 to 480px); the width is the setting `chat.roster_width`.
- **Module window containment and inner tile focus frame.** `<WindowStage>`, `<WindowPaneHeader>`,
  `<WindowBreadcrumbs>`, `<WindowModal>`, and `<WindowDrawer>` (`web/src/desk/WindowPane.tsx`) enforce a two-pane
  maximum per module window (peek in an aside pane, expand with `Enter` to a full page with header breadcrumbs,
  or tile a system instance of Files, Notes, or Browser via `<SystemInstancePane>`), with a 1px green gradient
  focus frame on the active inner tile and window-scoped modals and reference drawers (`<WindowCiteDrawer>`).
  Operations (`modules/ops/web`) is migrated end-to-end as the reference module.
- **Unified Requests window (`surface.requests`) and small inline chat pieces.** Consolidates embedded agent cards,
  outside seat MCP cards, seat-host tool approvals, MCP bridge approvals, Gatecrasher approvals, and Align proposals
  into one stream (`web/src/desk/RequestsWindow.tsx`) with `Queue` and `By agent` views, `Work through` guided mode,
  `"Show done (n)"` hidden by default, `"Later"`, bulk `"Approve all (n)"`, and inline Align proposal review.
  Approve all covers only the approvals shown that are waiting and not held, never high-risk or dangerous ones
  (those are answered one by one), and asks first. The window's single-key shortcuts work only inside it, never
  in a field or on a button.
  `<ChatInlineCardPiece>` and `<ReplyChipsRow>` (`web/src/agent/SmallPieces.tsx`) render compact inline confirms,
  pick-one, checklist, one-field, reference trays, receipts, and `⌥1–⌥9` / `⌥⏎` composer keyboard shortcuts.
- **Shared object action menu, Cite slot templates, and Git previews.** `<ObjectActionsMenu>` now renders a 3-icon
  quick row, always-shown filter, fixed 7-group order, 4 distinct Copy actions (`Copy`, `Copy raw`, `Copy link`,
  `Copy id`), and server-backed Pins/Bookmarks (`surface.objects_pinned`, `surface.objects_bookmarks`) managed in
  `Marks`. `registerCiteTemplate` (`web/src/cite/templates.tsx`) drives 6-slot hover previews and structured detail
  tabs (`Raw` last). Added `forge.pr` and `forge.commit` detection and resolution (`core/internal/kernel/forge_refs.go`).
- **Drop Pad system region (`Ctrl+Alt+D`) and server-backed Align & Trackers.** `<DropPadOverlay>`
  (`web/src/desk/DropPadOverlay.tsx`) floats or docks to the left, right, or bottom edge (taking its own strip when
  docked open, or collapsing to a puck/tab when hidden), auto-opens its drop-target drawer on page drags, syncs with
  `/api/m/align/droppads`, and stages file operations into Requests. Wired `AlignWorkbench` and `TrackersWorkbench`
  to `/api/m/align` and `/api/m/trackers`.
- **Align and Trackers wired to server stores (`P7`):** `AlignWorkbench` and `TrackersWorkbench` persist proposals,
  revisions, decisions, Drop Pads, tracker lists and items to `/api/m/align/...` and `/api/m/trackers/...`, subscribe to
  `align.changed` and `trackers.changed`, honour window arguments (`proposal`, `droppad`, `tracker`, `item`), inspect
  tracker items in an aside pane, and open `align` directly from proposal cards.
- **Git previews (MVP) for pull requests and commits:** `forge.pr` (`owner/repo#N`, org repo shorthand such as
  `surface#41`, and pull request URLs) and `forge.commit` (`owner/repo@sha` and commit URLs; never bare hashes) are
  detected as Cite chips and resolved read-only against GitHub's REST API (`surface.github_token_file`, optional for
  public repositories), falling back to issues when `#N` names an issue and offering "Open on GitHub" from the hover
  card.
- **Attention jump, settings categories, delete confirms, action toast and pop-out icons:** `attention.jump` (`⌘.`)
  now attributes seat cards to their seat and opens the Cards window (or Agent chat for MCP bridge approvals) instead
  of the embedded agent panel; Settings categories match the live `surface.*` keys; Layouts, Assist rules and Trackers
  ask before deleting; `<ObjectActionsMenu />` shows a visible feedback toast; and pop-out icons are reserved for real
  new-window actions (fixing canvas card pop-out in Planner/Writer/Content).

## [0.24.0] - 2026-11-28

- **Seats: more Nanite agents in the app.** Folders under `seats.dir` (agent config) or `SURFACE_SEATS_DIR`, each an
  agent directory, become seats: their own Nanite runner, data and conversation on the app's wire (`seat.<id>`),
  sharing the app's tools and approvals, context slots, router and reflexes. `GET /api/agent/seats`,
  `POST /api/agent/seats/{seat}/sessions`, `POST /api/agent/seats/{seat}/send`. Their cards name them, late answers
  go back to them, and their windows open behind. See docs/agent.md, "Seats".
- **Agent chat lists the app's own seats** beside a seat host's, chats on their wire, and forwards to them.
- **Desk:** any named agent's window (a seat over MCP or in the app) opens behind.

## [0.23.6] - 2026-11-28

- **A reload no longer leaves the chat input held.** A conversation store lets go of its attachment (and the input
  lease with it) when the page goes (`pagehide`), not only when it unmounts; a reload used to leave the old page's
  lease for up to 90 seconds, refusing sends with "Another window has the input".
- **Take over** in the agent chat when another attachment does hold the input.

## [0.23.5] - 2026-11-28

- **Agents in seats never pull a window to the front.** A window an outside agent opens (a seat over MCP, which names
  itself) opens behind whatever the owner has in front, idle or not; it shows in the tab bar and as "not seen yet" on
  the attention badge. The HTTP tools and the CLI keep the delegate rules. The Cards window keeps its rule (forward
  when the owner is not typing).
- **No double approvals.** The approvals queue leaves out the approvals of the chat in front, which shows them inline;
  leaving that chat does not open the queue (its button says they are waiting). `useFocusedWindow` is in the SDK.

## [0.23.4] - 2026-11-28

- **The Cards window no longer takes the focus while you type.** An agent's held questions open the Cards window behind
  the window or panel holding unsent text (desk: `surface.cards` comes forward only when the owner is not composing),
  and the Cards window no longer pulls itself forward when a question arrives while you type.
- **The "waiting" buttons sit in the middle of the top bar**, clear of windows' title bars and the composers.

## [0.23.3] - 2026-11-28

- **Nothing takes over while you type.** The approvals queue and a question its sender is waiting on (the modal in the
  middle of the page) no longer open over a text field you are typing in or have unsent text in; a button asks instead
  ("N approvals waiting", "A question is waiting · Answer"). `isOwnerTyping` is in the SDK.
- **Unsent messages are kept**: the agent chat keeps a draft per session and the embedded agent's composer keeps its
  draft, across switching chats and reloads (this browser).

## [0.23.2] - 2026-11-28

- **A chat with no messages yet opens empty** instead of "events is not iterable": a host's history window for an
  empty conversation sends `events: null`, which the conversation store now takes as no events.

## [0.23.1] - 2026-11-28

- **Rename a seat** from its menu: a display name for the roster, the session header, Forward and the approvals
  queue (`chat.seat_names`; the seat's definition keeps its own name, shown in its details).
- **Quieter roster:** no "continuity" or "N/max" chips; the shape is in the seat's details.

## [0.23.0] - 2026-11-28

Agent chat: roster management and chat features (seat host with sessions CRUD, usage and ask mode).

- **Roster management.** A seat's menu: pin, hide (`chat.hidden_seats`; "N hidden seats" shows them), and details
  (runtime, boot commit, MCP servers, Surface tools, boot dir) with its archived sessions to restore or delete. A
  session's menu (or double-click): rename, archive. The session header's title renames in place.
- **Usage strip** under the session header: session cost, last turn's cost, context window use and turns, refreshed
  after each turn (seat host `GET /sessions/{id}/usage`).
- **Ask before tools** switch per session: the agent asks through the approvals queue instead of running freely (seat
  host `PATCH /sessions/{id} {ask}`).
- **Standing MCP approvals are kept** (migration `0005_mcp_grants`) instead of lasting until a restart; listed and
  revoked under "Always allowed" in the approvals queue (`GET`/`DELETE /api/mcp/grants`). Dismissed approvals stay
  dismissed across reloads in this browser.
- **"A new version is running"**: after the app's server restarts with a new page bundle, open tabs offer Reload.

## [0.22.1] - 2026-11-28

- **Agent chat opens at the newest message.** The thread drew a spinner in place of its scroll area until the history
  was in, so the stick-to-bottom hook (which attaches once, on mount) never attached: a chat opened part-way up and
  did not follow new messages. The scroll area is now always drawn, with the spinner inside it.

## [0.22.0] - 2026-11-28

Agent chat (the `chat` module) quality of life, on libs `agent/chat` v0.2.0.

- **The thread is the conversation.** Tool calls (but a `card_ask`) and the agent's reasoning fold into one activity
  line pinned above the composer: what the agent is doing now and how many steps. Clicking it opens the timeline,
  turn by turn, with each call's input and output and the reasoning. Reasoning parts now reduce to `thinking` items
  (`@hollis-labs/surface-chat`); the embedded agent's thread does not draw them.
- **No replay.** A chat draws its latest messages at once from the wire's history window (`GET …/history`, setting
  `chat.history_messages`, default 25), then follows the stream; older messages load as you scroll up, keeping your
  place. It sticks to the newest message unless you scroll up. Conversation stores gain `loadOlder`, `search` and
  `jumpTo`; a host without history is read from the start of the stream as before.
- **Search** a chat (header) across its whole history; a hit is read back to and scrolled into view.
- **Roster order:** pinned seats first (pin on hover, drag to reorder; `chat.pinned_seats`), then seats active within
  `chat.recent_minutes` (default 15), most recent first, then the rest by name.
- **Approvals queue:** every seat's pending tool approvals and the MCP approval-bridge cards in one modal, which opens
  itself when something new arrives (`chat.approvals_auto_open`) and closes when the queue is empty. Allow, allow for
  the session, deny, per item or all at once; dismiss all; snooze (`chat.approvals_snooze_minutes`, default 10). Needs
  a seat host with `/approvals`.
- **Forward to agent:** an object action on anything the page can name (cites, notes, drafts, chat messages) that
  hands it to a seat as a turn (seat host `POST /seats/{seat}/send`). Chat messages get the object actions menu
  (copy, bookmark, mark, forward).
- **Page:** `ModuleWeb.overlay` (a module component drawn once over the page) and `claimCards` (a module takes some
  cards out of the Cards window). `describeToolCall` and `baseToolName` are exported from the SDK.

## [0.21.5] - 2026-11-28

- **Cards say which agent asked.** A card from an MCP client that names itself (`X-Surface-Agent`; a seat host sends
  the seat) records it as `agent`, shown in the Cards window instead of "agent", with when it arrived. An optional
  `X-Surface-Reply-To` is kept as `reply_to` (a seat host sends its session id) so the host can route the answer.
- **A seat's answers go back to the seat.** A late answer to an outside agent's card is no longer queued for the
  embedded agent; its host fetches it (`GET /api/cards/{id}`) and marks it delivered
  (`POST /api/cards/{id}/delivered`). A seat's question is answered in the Cards window (which opens), not in the
  embedded agent's panel. Migration `0004_cards_agent`.
- **Cards window: newest first, pending only.** Open cards are listed newest first; answered and dismissed ones are
  behind "Show".

## [0.21.4] - 2026-11-28

- **Cards window: Clear all.** Dismisses every open card after a second click to confirm; an agent's questions close
  as declined. When the window was opened from the chat, it closes afterwards.
- **Show-only module cards can be dismissed.** An entity card with nothing to answer (a `tracker.list` or `tracker.item`
  from `card_show`) had no action besides opening its module, so it stayed in the Cards window; it now has Dismiss.

## [0.21.3] - 2026-11-28

- **MCP approval bridge.** A client that names itself with `X-Surface-Agent` (a seat host sends its seat) now gets
  write and confirm tools too; they ask the owner first with a card naming the caller and wait up to ten minutes.
  Anonymous clients keep read and act only. A write tool's card offers Allow once, Always allow for that caller (until the app restarts) and Deny;
  a confirm tool asks with an approval card every time. Seat-host agents can now use tools like `align_propose` and
  `droppad_create` with the owner's approval.
- **Cards that drew as "no way to draw this kind".** `tracker.list`, `work.item`, `align.proposal` and `align.droppad`
  were offered by `card_show`/`card_ask` (and are entity kinds in the core) but had no renderer; they now draw with the
  entity card renderer like `tracker.item` and `registry.record`.

## [0.21.2] - 2026-11-28

- **Chat cards for agents on MCP.** An agent that reaches the app's tools over MCP reports them as
  `mcp__<server>__<tool>` or titles them `<server>: <tool>` (Claude's ACP adapter). The chat transcript now keys its
  card renderers on the tool's own name (`baseToolName`), so `card_ask` and `card_show` calls from seat-host agents
  draw as cards in Agent chat instead of plain rows.

## [0.21.1] - 2026-11-28

- **Security:** go.opentelemetry.io/otel/sdk, sdk/log, sdk/metric and the OTLP exporters to v1.47.0 (otlploghttp
  v0.23.0), fixing GO-2026-6974 (attribute length limit bypass), which govulncheck found reachable through the
  workbench's model client. `govulncheck ./...`: no vulnerabilities affecting the code.

## [0.21.0] - 2026-11-28

- **Surface ships modules; apps live in their own repositories.** `apps/desk` and `apps/studio` are removed.
  Their modules go to Basalisk (`hollis-skunkworks/basalisk`); Exo (`hollis-labs/exo`) already worked this way.
  `examples/demo` is a preset with every module, for CI and local development (`make demo`); it is not a product.
- **Apps in other repositories get Surface modules' views.** `surface generate` writes `@surface/modules/<id>` for
  each Surface module with a web entry (no machine paths in generated files). `surfacePage()` resolves it from the
  Surface module the app requires (`go list -m`), resolves those files' imports from the app's `node_modules`,
  compiles them with the automatic JSX runtime, and writes `src/generated/surface-modules.css` (a Tailwind
  `@source`; import it from the app's CSS and keep it out of git).
- **Agent chat module (`modules/chat`).** Chat with agent seats a seat host runs: continuity seats and concurrent
  seats with nested sessions, state, stop/start/restart/reset and the agent log, on the agent/chat conversation
  wire. Settings `chat.url` and `chat.key_file` (the token never reaches the browser).
- **`@hollis-labs/surface-page/sdk` exports `ChatItemView`**, the chat transcript row renderer.
- **Usage Monitor:** `usage.url` has no default (set it); `usage.key_file` defaults under `~/`. Lint findings fixed.

## [0.20.0] - 2026-11-22

- **API key events.** Every key made or revoked (a person's, an admin's, a module's) is published to modules
  as `identity.key.created` / `identity.key.revoked` with a `module.KeyEvent` (no secret), for an activity
  feed or audit log. `identity.*` events are not streamed to the page. Needs Substrate's `WatchKeys`.
- **`GET /readyz`.** A public readiness probe: the worst status of the modules that implement `module.Readier`,
  `{"status"}` only, 503 when down. `/healthz` stays the liveness probe.
- **Native Trackers (`modules/trackers`).** Lists of categorized work.
  - A tracker has a unique slug, a title, a summary, a category, de-duplicated tags, a lifecycle (active,
    paused, completed, archived) and free-form metadata and extras.
  - Its items have their own lifecycle (todo, in_progress, blocked, review, done, parked), plus category, tags,
    position and assignee.
  - Agent tools: `tracker_list` (by category, lifecycle, tag or text), `tracker_get`, `tracker_create`,
    `tracker_update`, `tracker_item_add`, `tracker_item_update`, and `tracker_item_delete` (asks for
    confirmation).
  - Also adds routes under `/api/m/trackers/` (lists, items, reorder), the event `trackers.changed`, the refs
    `tracker.list` and `tracker.item`, and the command `trackers.open`.
  - A Trackers window groups items by category, status or tag. In this release it reads the lists from the
    module, but item edits made in the window stay on screen.
- **Visual Alignment & Drop Pad (`modules/align`) and its workbench.**
  - **Proposals** come in three kinds: architecture (nodes, edges, groups, callouts), triage (buckets) and
    timeline (phases). Each is draft, proposed, approved, changes_requested or parked, and every edit is kept
    as a revision.
  - **Drop Pads** collect files or references for a copy, move or reference.
  - Agent tools: `align_list`, `align_get`, `align_propose` (`open: true` shows it), `align_update`,
    `align_decide`, `droppad_list`, `droppad_get`, `droppad_create`, `droppad_update` and
    `droppad_stage_files`.
  - No tool moves files. Only `POST /api/m/align/droppads/{id}/execute` does, and it really copies or moves
    local files.
  - The workbench window (Architecture, Triage, Timeline, Drop Pad; opened with the command `align.open` or the
    menu) lists proposals from the module. In this release its decisions and Execute buttons change only the
    screen.
  - Trackers and align are both part of the `desk` and `studio` apps.
- **Module entity cards, with live records, in `card_show` and `card_ask`.**
  - The new card kinds are `entity` and module kinds such as `ops.workstream`, `ops.agent`, `ops.host`,
    `registry.record`, `tracker.item` and `work.item`.
  - The payload holds `ref`/`refs`, an optional view (card, compact or detail), and an optional question with
    options. A card with a question or options is answered like any other.
  - With refs and no data, the server fills each record in through the module's ref resolver.
  - Refs can be module refs (`ops:`, `registry:`, `tracker:`, `align:`, …), Torque ids (`CW-`, `EP-`, …),
    `caster://`, `msg://` and file paths.
  - The card shows agent, host, registry and tracker-item layouts and has an "Open in Module" button.
  - Cite chips understand `align:`, `droppad:`, `tracker:` and `tracker.item:`, and can be dragged
    (`application/x-surface-cite`).
- **Visual change approvals.**
  - An approval card can carry `before_snapshot` and `after_snapshot`, a list of `changes` (label, path,
    added/removed/modified, before, after, impact) and `callouts` (concern, warning, info or security), with a
    `view_mode`.
  - `card_ask` fills the "before" side from live settings when the changes name settings keys.
  - The card shows callouts and Diff, Now vs After, and Topology (architecture) tabs. `modules/approvals`
    passes these fields through its gate.
  - Per-change approval of a scope request now depends on asking for more than one scope.
- **Surface's own Folio preset pack (`scaffolding/`).**
  - It's a separate Go module, `github.com/hollis-labs/surface/scaffolding`, on `substrate/folio`. It is not an
    npm package and the root build doesn't import it.
  - It holds the `surface-app`, `surface-desk` and `surface-ui` presets (`folio --preset-pack …`).
  - Cross-framework conformance tests check the generated files byte for byte against their output before the
    move, and check the shared `agent-dir` dependency.
  - It has its own CI workflow (`scaffolding.yml`: vet, race tests, lint, public scan). Its source history was
    imported from `tools/folio`.
- **Demo data uses neutral host names, paths and addresses** (`example-host`, `/workspace/example…`,
  `192.0.2.x`). The few remaining matches are allowlisted per commit in `scan-public.allow`.
- **Lint and formatting fixes.** A failure to list trackers now surfaces as an error to the agent, instead of
  "no lists yet". The studio wiring now includes trackers and align.

## [0.19.1] - 2026-11-22

- **The desk on a narrow screen.** Below 720 px wide, the desk shows the focused window full width instead of
  tiling every window side by side, which made each one a few dozen pixels wide on a phone. A switcher in the bar
  lists the open windows and closes the one shown. The agent panel takes the whole screen while it is open. The
  saved arrangement is left as it is and comes back when the screen is wider. `web/src/desk/narrow.ts`.
## [0.19.0] - 2026-11-22

- **API keys in the account menu.** Everyone signed in can make keys for their own agents and scripts. Each key
  has a name, Read and act or Read only access to this app, and an expiry of 30 or 90 days, a year, or never.
  The secret is shown once to copy. You can see when each key was last used and revoke it. Administrators also
  see and revoke everyone's keys. A key acts as its maker and never with more than the maker holds (Substrate
  4576546).
- **`module.Caller.For` and `module.User.For`.** For an API key a person made, this is that person
  (`user:<id>`), on `Verify` and on the app's own routes (`UserOf`), so a module can attribute the key's work to
  them.
## [0.18.1] - 2026-11-22

- **Recovering a locked-out account.** A recovery link (`<app> identity recover --user <name> --url …`, made on the
  host) opens a page that signs that person in once. There they set a new password, remove their passkeys and
  turn off two-step sign-in, as needed. Needs Substrate 195cd13.
- **A passkey the app doesn't know is explained.** Signing in with a passkey that isn't registered here (removed,
  or saved for another install) now says so and points to the password form below it, instead of a generic
  failure. The steps that add a passkey suggest saving it to the same password-manager item as the password.
## [0.18.0] - 2026-11-22

- **Modules can add host names for their public routes (`module.PublicHosts`).** The host guard answers only
  at IPs, localhost and `SURFACE_ALLOWED_HOSTS`, read once at start. A module can now add names live with
  `module.PublicHostsOf(h)`, then `Set(names)` (nil removes them). They are answered for that app's
  `module.Public` routes only, never the page, sign-in or other routes. IPs, ports and wildcards are refused.
  The use case is a hub whose public URL changed: it keeps taking its runners at the old name until they have
  moved. `moduletest.Host.PublicHostNames` records the names in tests. Additive: the `Host` interface is
  unchanged.
- **Icons lucide 1.x renamed draw again.** `<Icon name>` names lucide dropped as aliases drew a dot: the account
  menu's Passkeys (`fingerprint`), and `trash-2`, `alert-triangle`/`triangle-alert`, `square-arrow-out-up-right`,
  `file-plus-2`, `history`, `code-2`, `building-2`, `shield-alert`, `check-circle-2`, `pause-circle`, `list-ul`,
  `archive-restore` in the modules. A test now checks every `<Icon name>` against lucide. Work kinds stored with
  the old names keep their icons.
- **Two-step sign-in (TOTP).** For apps with sign-in: the account menu's "Two-step sign-in" sets up an
  authenticator app (QR code or key, one code to confirm, ten recovery codes shown once to copy or download),
  makes a new set of recovery codes, or turns it off (each takes a code). Signing in with a password then asks
  for the code, or a recovery code. When Substrate's `identity.require_second_factor` lists the account's
  role, the gate asks for a passkey or an authenticator app before the app opens. In Users and invites, an
  admin sees who has two-step on and can reset it for someone who lost their app. Needs Substrate e25430c.

## [0.17.0] - 2026-11-22

- **Sign-in (opt-in), through Substrate identity.** `auth: identity` in an app's `surface.yaml` turns it on; the
  default `auth: off` leaves apps as they were, and `desk` and `studio` stay off.
  - With it on, Substrate serves the identity routes. Every other `/api` and `/mcp` request needs a verified
    credential: a session cookie, an API key, or a token minted from one. Reading takes `<app>.read`, and changes
    take `<app>.use`.
  - The page and its assets stay public, and so do module routes marked `module.Public`. Binding beyond loopback
    is allowed, because auth decides.
  - See `docs/sign-in.md`.
- **Module contract (additive).** `module.User`, `module.WithUser` and `module.UserOf(ctx)` give a module the
  signed-in user, with their role and scopes (`HasScope`, `Person`). `module.Public` marks a route that needs no
  sign-in. Modules written against 0.16 compile unchanged.
- **The CLI signs its requests** with an operator key kept 0600 in the app's data directory.
- **The page's AuthGate.** Setup from a setup link, sign-in, "set up on the host", and an expired session. Requests
  are same-origin, add `X-Requested-With`, and return to sign-in on a 401. An account menu offers changing the
  password and signing out. `mountPage` takes the generated `app` (name and title) for the gate; it is optional, so
  an existing call still works.
- **HTTPS, trusted proxies and passkeys** for apps with sign-in.
  - `<APP>_PUBLIC_URL` sets the identity public URL (Secure cookies, the passkey relying party), and its host is
    allowed by the host guard.
  - `<APP>_TRUSTED_PROXIES` names the proxies whose forwarded headers are trusted.
  - `<APP>_TLS_CERT` and `<APP>_TLS_KEY` serve HTTPS directly, re-reading the certificate when the files change.
  - The page offers "Sign in with a passkey" (in a secure context, when the server offers passkeys), an "Add a
    passkey" step after the owner is created, and a Passkeys dialog in the account menu (add, remove,
    passkey-only).
- **Invites and a users page.** An invite link (`/invite#c=…`) shows "Join <app>" with the invite's role;
  accepting creates the account and signs in. Admins get "Users and invites" in the account menu: people and
  their roles (change, disable), new invites for a role, and pending invites to revoke.
- **Module contract (additive): Keys.** `module.KeysOf(h)` returns the app's key service when it has sign-in, with
  no change to `Host`. A module can mint identity API keys with the app's own scopes for what it launches (an
  agent, a device), revoke them, and verify bearers on its `module.Public` routes. The owner sees and can revoke
  them. `moduletest.NewKeys` gives tests an in-memory store.
- **Substrate** bumped to 90857c1 (identity roles, setup links, passkeys, public URL, trusted proxies, invites).
- **The app's providers file.** The embedded agent can take its model providers from a Nanite `providers.yaml`
  the app keeps outside the agent directory: `<app data dir>/agent/providers.yaml`, or `providers_file` in
  `agent.json` (`SURFACE_AGENT_PROVIDERS_FILE`). It is staged into the agent directory before each turn, so an
  edit applies on the next message, and when it selects `use.chat` the agent needs no `gateway_url`, `key_file` or
  `model`. A module's settings page can offer Anthropic, OpenAI-compatible and gateway providers this way. An
  existing gateway configuration works as before (`docs/agent.md`).
- **`<app> call` waits as long as the tool does.** It had a 60 s client timeout, so a tool that waits on purpose
  printed nothing; `--timeout` sets one when wanted. The other client commands keep 60 s.
- **Evolved Blade Runner and a design pass.** A new theme, a taste guide (`docs/taste.md`), workflow golden
  samples, and refinements to the registry's card, dialog and cite components. Navigation gains 3-level groups,
  Settings becomes a two-pane workbench, and there is a reusable `ObjectActionsMenu` and a Cite drawer.
- **Ops redesign.**
  - Kanban cards show the full title and an activity pulse driven by the event bus, with footer actions and a large
    detail modal.
  - Activity and History are timelines; Follow-ups is a full-page card grid; Fleet has line-art server cards with a
    detail modal.
  - Agents, sessions and Usage get line-art emblems, stepped meters and click-into detail.
  - The board's view tabs and card actions are icon-only, and Kanban/Cards filters move to a view toolbar, so the
    subnav no longer shifts.
- **Registry as an operational wiki and knowledge graph.** Inline editing, icon-gated inspectors (fields,
  relations, schema, history and governance), a search-and-select relationship linker, readable object chips, and
  in-module back navigation. The overview sweeps larger draft catalogs.
- **Fixed:** chatstream card status and receipt pills, the submit toast's timing, and the Cards window's focus and
  auto-close.
- **Fixed: the workbench tests on macOS.** They wrote key files under `t.TempDir()` (`/var`, a symlink to
  `/private/var`), which the secrets resolver refuses. Six tests failed, and `TestRunsAreLimited` hung until the
  test timeout; it now fails after 30 s instead.
- **Sample data uses generic hosts and paths**, and the repository's history was rewritten to remove deployment
  names. Tags before this one were re-pointed at the rewritten commits; this is the first release cut from the new
  history.

## [0.16.0] - 2026-11-21

- **Ops: "assigned, no live agent".** A workstream's tasks that are assigned or claimed by nobody live are flagged
  on the board, in the drill-in and in Activity.
- **Terminal: links open whole, however they wrap.** A URL a program hard-wraps at the edge (as `claude
  setup-token` prints its login URL) is linked across its lines, as a soft-wrapped one already was; clicking any
  part of it opens the whole URL. Only http and https open, in a new tab, with no opener and no referrer. The
  web-links addon is replaced by the terminal's own provider (`registry/ui/terminal.links.ts`).

## [0.15.0] - 2026-11-21

- **Ops: `ops_brief`**, the Lead Orchestrator's running brief built from Ops data: what needs the owner or the
  orchestrator (holds, unsequenced orchestration requests, blocked tasks), stalled workstreams, what changed, in
  flight, live agents, fleet and budgets, each source with its freshness and the known gaps listed. An MCP read tool
  and `GET /api/m/ops/brief` (JSON or `?format=markdown`).
- **Ops Usage:** cards for the paid media suites (design, audio, video) and Tripo, through per-source adapters.
- **Fixed:** the Agents tab showed no rows after Tether's live-agents feed changed shape.

## [0.14.0] - 2026-11-21

- **The agent's own Tether mailbox.** With `identity.tether` in the agent directory's `host.yaml` and a `mailbox`
  section (`url`, `credential_file`, `poll_seconds`) in the agent config, Nanite reads the agent's own mail: each
  unread message becomes a notice turn, shown in the conversation as *Tether mail* and marked read once handled.
  Mail keeps its own Nanite history. No Surface module polls the agent's address alongside it (docs/agent.md).
- **Nanite v0.16.0** (Substrate BOM unchanged, b123217). Conversation integrity: an interrupted-turn offer
  with `integrity: blocked` shows only the offered discard and reset actions, with the reason. **Reset
  conversation** (owner only, refused while a run is active) moves the chat to a new Nanite conversation
  through `Runner.ResetChat` and keeps the old one on disk. The agent panel now draws every interrupted-turn
  offer (resume, discard, reset), and turns after a reset follow the chat's current Nanite conversation.
- **Ops Usage:** the Tether AI router has its own card with a labelled window (since 00:00 UTC, plus 30 days); the
  LLM gateway card says it is not collected yet; a budget that cannot be evaluated says why.

## [0.13.1] - 2026-11-21

- **Ops: Usage tab, first source.** Cards per paid or rate-limited source with usage against limit, reset time and
  a status colour; details show history and the biggest consumers. The llm-gateway card reads Tether's AI usage,
  budgets and budget alerts. Subscription sources (Claude, Codex, agy, opencode) follow.

## [0.13.0] - 2026-11-21

- **Ops: Agents view.** The live agents, awake or sleeping, with host, state and last activity. It reads Tether's
  unified live-agents feed when deployed; until then it falls back to Tether-launched sessions with a banner
  (kit-booted agents appear once the feed is live).
- **Ops: Fleet view.** The fleet's machines from Cerberus; a machine shows its agents and the last hour of CPU,
  memory, disk and load (5-minute samples). Uses Cerberus's fleet snapshot when it exists, else bounded host reads.
- **Nanite v0.15.0**, Substrate BOM b123217 (libs agentdir v0.6.0). Nanite's per-agent Tether identity and mailbox
  are not wired.

- **Ops: Agents view.** The board shows live Tether sessions and kit seats with agent identity, host,
  awake/sleeping state, last activity and workstream links. A shared bounded refresh also serves the
  read-only `ops_agents` tool; unavailable observations remain explicit.

## [0.12.1] - 2026-11-21

- **Ops: Settle.** A complete workstream can be settled: `settled_at`, `settled_by` and a final summary are recorded,
  and it is hidden from the board by default (never deleted; "show settled" and History still show it).
- **Ops: Send to orchestration.** Planned, parked and queued workstreams have an action that takes an optional note
  and sends the Lead Orchestrator a `sequence_and_launch` request (workstream, Registry identity, links, note); the
  document records `orchestration_request` and the feed shows it.
- **Browser:** a snapshot request without a URL answers "url is required".

## [0.12.0] - 2026-11-21

- **Ops: the owner's stage model.** Workstreams move planned → parked → queued → in flight → landing → complete
  (dropped stays). ops/v1 documents carry `planned | parked | queued | in_flight | landing | complete | dropped`;
  older values are read and mapped (planning → planned, in_review and adoption → landing, active → complete;
  planning or planned with `held` → parked), and an unknown stage is shown as a problem instead of being filed as
  planned. Ops writes only the new keys and keeps fields it does not know. A read-only comparison reports how the
  live documents map.
- **Front desk:** decided plans show as decided after a reload; the conversation's live streams close promptly on
  shutdown.

## [0.11.0] - 2026-11-21

- **Front desk (opt-in).** `"front_desk"` in the agent config turns on Nanite's front desk: a request can become a
  plan the owner accepts or declines in the panel, with background jobs whose results are delivered in order,
  once, across restarts (durable plan and delivery rows, recovery at start). Off by default.
- **Browser: styled snapshots.** A page that cannot be framed can open as a static, styled snapshot: fetched
  through the public-only fetcher, sanitized (no scripts, forms, frames or navigation), CSS and images inlined, shown
  in a fully sandboxed frame under a no-network CSP; links are listed beside it. Unsupported CSS is dropped per
  rule and counted. Logins and script-driven pages do not work there; Reader remains the fallback.
- A Scratch test no longer reads a row before the import wrote it.

## [0.10.2] - 2026-11-21

- **Fixed: Studio crashed on start in 0.10.1.** The agent's worker could ask a module to describe a desk window
  before the app had started that module (Workbench, with a nil library). Windows are described only once their
  module has started, and Workbench guards it too.

## [0.10.1] - 2026-11-21

- **Browser: real search results and a readable view.** A DuckDuckGo search shows a results list (titles, snippets,
  links) parsed server-side; a page that cannot be framed opens in a reader that keeps headings, links and images,
  rendered as structured blocks (no page HTML in the app).
- **Browser: every agent fetch is public-only.** One guarded fetcher for agent fetches and agent-opened windows:
  HTTP(S) on 80/443, resolved once and pinned, every redirect re-checked, loopback, private, link-local, tailnet
  and reserved targets refused, credentials stripped, size/time/concurrency limits. The owner's own browsing keeps
  reaching internal services, with a separate cache and no credentials.
- **Fixed: an approval card could be shown twice, or lose track of its answer, after a reconnect** (the card's
  record was lost when the reconnect cancelled it right after showing).
- **Old agent-folder snapshots are pruned** at start and after a rebind: kept when bound, among the newest 10, or
  used in the last 7 days.

- Prune old module-agent snapshots at boot and after rebinding, retaining current bindings,
  the newest 10 snapshots and seven days of use. Recovery reports a missing snapshot explicitly.

## [0.10.0] - 2026-11-21

- **Choose a module’s agent.** Settings and the agent panel’s Profile picker can bind any module to a
  validated Nanite agent folder. Bindings override built-in profiles and reset live. Turns use isolated
  authored snapshots and record the selected source folder in the run log. Bound agents share the app’s
  runtime and permissions; ignored `host.yaml` runtime keys are shown in the UI and logged. A bound agent's tool
  packages may not ask for environment passthrough or Warden tokens.
- **Workflows (`modules/workflows`, in Studio).** Workflow briefs with user, agent and system stages, a review
  handoff (prepared Markdown) and the designer's slot; the home for the workflow-designer agent.
- **Command palette search providers.** A module contract addition (`Manifest.Palette`): read-only async search
  from any module, with Notes, Files and Browser providing; a Tabs mode over open Browser windows (close, All or
  Focused scope). See docs/writing-a-module.md.
- **The top bar's Inbox shows the unread count**, live from the inbox module's existing check.
- **A Module-conventions pack** for agents that design Surface modules (`agents/packs/surface-module-conventions`).

## [0.9.1] - 2026-11-21

- **Ops finds plans and epics through linked tasks.** When a linked task belongs to a Torque plan (or epic), the
  workstream shows that plan expanded, marked with the task it was found through; its tasks join the roll-up and
  Activity within the same bounds, and "Link this plan" links it for good.

## [0.9.0] - 2026-11-21

- **Ops: Activity across workstreams.** A board-level Activity view: one feed, newest first, over every workstream
  (in-flight first in the refresh order), each row labelled with its workstream; filters for workstream, stage,
  source and time. `GET /api/m/ops/activity`; `ops_activity` without an id reads it; the ops slot shows the latest
  line. Bounded per refresh round (240 calls) with the per-workstream caches reused.
- **Ops: linked Torque plans expand into their phases and tasks** in the drill-in's Tasks tab, with live states; a
  plan's tasks count in the roll-up and feed Activity, within the same bounds.

## [0.8.0] - 2026-11-21

- **Nanite v0.12.1.** Fixed: the internal prompt that asks for a closing reply at the step limit no longer shows up
  in the conversation's history as an owner message, and no longer acts as a turn boundary for compaction (since
  v0.9.0). v0.12.0's tool registry is left off.
- **A daily token cap per agent** (Nanite v0.11.0): host.yaml `runtime.daily_token_budget`, 0 or absent for none
  (UTC day, survives restarts). At the cap a turn is refused with a readable 429 and its reset time; the 80% notice
  shows in the panel.
- **Stop everything** (owner only): `POST /api/agent/stop-all` and the agent panel's menu cancel the agent's running
  turns, subtasks and background work. The agent then refuses new work until the app is restarted.
- **Substrate BOM f70a163**: libs agentdir v0.5.0.

## [0.7.0] - 2026-11-20

- **Nanite v0.10.0 and an opt-in auto mode.** `"auto_approve": true` in the agent config turns on Nanite's
  AutoApprove (off by default; for testing): tool calls that would ask are allowed and logged, explicit denies still
  deny, a missing Warden grant fails the call at once instead of holding the chat. The startup log and
  `/api/agent/setup` show it.
- **A warning at start when the agent's authored context outgrows its Context budget**, and the budget in the
  startup log (`context_tokens`); a regression test with a large seat's context.

## [0.6.0] - 2026-11-20

- **The agent's context files arrive whole.** The Context slot's budget is the per-turn block Surface assembles
  (bounded as before) plus room sized at start for the agent directory's own `context/` files and the largest module
  profile's. Before, a 2000-token cap trimmed or skipped authored context (a seat's carried-over notes, the Agent
  Architect's facts). Changing context files takes effect at the next start.
- **Nanite v0.9.0.** The latest tool step survives step compaction; a turn that reaches its step or turn limit ends
  with a short closing reply; `max_tokens` and `max_steps` from the agent config reach Nanite as its limits.
- **Fixed: a flaky approvals test** now waits on the module's events instead of time.

## [0.5.0] - 2026-11-20

- **Nanite v0.8.0.** Conversations are created atomically by Nanite (`Agent.EnsureConversation`); Surface's own
  initialization lock is gone. Tool-package approvals and runtime state live in the app's data directory
  (`<data dir>/agents/<app>/`), no longer in the agent directory: approvals granted before this release are asked
  again once. Also from Nanite: Warden waits survive restarts, optional `runtime.cache_ttl`.
- **Compaction settings come from the agent's host.yaml** (`runtime.compact_at`, `runtime.compact_keep_tokens`),
  read by Nanite. Surface fills in 110000 and 22000 only for a value the file leaves out; the startup log shows the
  effective values.
- **Substrate BOM 3b89e9c**: libs agentdir v0.4.0, llm/core v0.5.0.

## [0.4.1] - 2026-11-20

- **The npm packages carry the version.** 0.4.0 was tagged without the package version bump, so its npm packages
  were not published; 0.4.1 is 0.4.0 with `@hollis-labs/surface-*` at 0.4.1. No code change.

## [0.4.0] - 2026-11-20

- **The agent runs on Nanite v0.7.0, and libs agent/host is gone.** With no `SURFACE_AGENT_RUNNER` set and a
  complete agent config, every Surface app's agent is a Nanite agent on the conversation wire (`scripted` remains
  for tests; any other value, including `host`, refuses to start with a clear error). Parity with the old engine:
  compaction at `compact_at` 110000 keeping `compact_keep_tokens` 22000 (host.yaml), the Context slot never
  compacted, turns interrupted by a restart recovered at start, Nanite steering in place of the old reflex path,
  per-tool timeouts (5 min, 70 min for tools that wait on the owner). The `agent/host` runner, the legacy Engine
  seam, the engine-served agent-host/1 routes under `/api/agent` and the page's agent-host/1 client
  (`packages/chat` `wire.ts`/`store.ts`) are removed; `/api/agent` keeps setup, context, slots, profiles, reflexes,
  rules and classify. An app with no model configured still starts and says so (setup `ready=false`, a turn 503).
- **Conversations from the old engine carry over.** The transcript is kept as it was; the first Nanite turn starts
  a fresh model history with a note that the earlier messages are in the transcript, and slot notes and standing
  instructions carry the context.
- **Fixed: a first turn could fail with 502 or 409.** Nanite conversation creation is serialized between turns and
  event steering, and startup reconciles the conversation before it accepts turns.
- **Desk shows the life of every message the owner sends** (`modules/assist`): Done for you → Sent has a timeline
  per message (sent, queued, delivered, read, replied) from Tether's event stream, alert cards for a recipient
  offline, a request not acknowledged and a reply that could not be delivered, and the request's Torque task when
  there is one. Request states (acknowledged, in progress, done, declined, blocked) are read from the request.*
  events as they land in Tether/Torque.
- **Workbench on Nanite 0.7.0's public packages**: `agent/providers`, `agent/authored` validators and in-process
  evals with stub tools replace Surface's stopgaps.
- **Nanite v0.7.0** (tagged), Substrate BOM 0d8ca5d, libs agentdir v0.3.0.


- **Module agent profiles (`Manifest.Profile`).** A module may ship an agent profile in `modules/<id>/profile/`: a
  Nanite agent directory without host.yaml or .mcp.json (agent.md; optionally context/, skills/, variants/,
  tools/, steering.json; evals/ is the Workbench's and ignored), embedded with `module.ProfileFS`. On the Nanite
  runner each turn runs as the conversation's pinned profile, else the focused module's, else the app's seat; the
  owner pins one with the Profile picker beside the slot in the agent panel (`POST /api/agent/profiles/pin`), the
  agent with `profile_switch` (act; a profile never changes tools, levels, grants or the Approver). Pins are kept per
  conversation. Nanite opens on a staged directory (`<data dir>/agents/<app>.staged/`, the seat with the profile
  over it, rewritten before each turn); the owner's agent directory is not changed. The run log has a `profile`
  column; `agent.turn` carries it. Profiles are checked at boot with libs agentdir and Nanite's `agent/authored`
  validators; one that fails is left out with the reason in the log. Variants are a profile's internal helpers
  (subtasks), and the `subtasks` and `skills` groups are turned on when a profile needs them; tool packages are
  offered only when the agent config turns `tools` on. Off on the host runner. `steering.json` is checked, not
  applied yet. The Workbench names its profile (the Agent Architect, `modules/workbench/profile/`), so Studio works as the Architect while the Workbench is in front.
- **Nanite main (v0.6.1-0.20261120160952-50b6e5fc121c)** (superseded by v0.7.0 in 0.4.0): authored validators, tool
  packages, steering and resume.
- **Operations (`modules/ops`, in Desk): the owner's workstream board.** A workstream is a concept of any size,
  from one task to a mesh-wide change, and nests: an optional parent, children worked out from the copy (Tether's
  `;parent=ws:` idea as a field). Each is one revisioned Caster document under a new `ops/v1` contract
  (`caster://ops/ws.<id>`; its id is a slug, 1:1 with the Registry workstream key), and the Queued band's launch
  order is one document (`caster://ops/queue`); the module's database is a working copy read again every 15 s, and
  every write publishes `ops.changed`. The board: Planning, Planned, a separate numbered **Queued** band (reordered
  by drag or up/down, among siblings only; advisory, it does not drive dispatch) and In Flight, with Review,
  Adoption and Active behind Later; Kanban and Cards; one level at a time, top concepts first, "N inside" steps in.
  Cards show the owner, held flag, age in stage, the Torque roll-up and the last activity, and a suggested stage
  when the tasks point elsewhere (moves stay explicit). The drill-in: Overview (children, links by role as Cite
  chips, `registry:` chips for Registry ids, the active-when checklist, purpose and notes), Tasks (the Torque
  roll-up, children's included), Activity (Torque task state, `STATUS` comments, status-stream rows where a
  `status_ns` is set, and Ops moves, in one timeline) and History (moves, and Caster revisions with a line diff).
  The agent's `ops_list`, `ops_get`, `ops_activity` (read) and `ops_create`, `ops_update`, `ops_move`,
  `ops_queue_reorder`, `ops_link`, `ops_unlink` (write), the `ops` slot, and the `ops.workstream` Cite kind
  (`ops:<id>`). Its own allowlisted Tether link (`ops.tether_command` or `ops.tether_url`) has no launch,
  dispatch, claim or team tool. A seed maps the owner's tracker (threads and follow-ups) into workstreams as a
  preview the owner edits and applies in the page (`ops_seed` opens one and writes nothing): stages map flight,
  queued, review and landed to In Flight, Queued, In Review and Adoption; tasks become `torque.task` links;
  follow-ups go onto the workstream they name or to the owner's list; proposed concept groupings stay off until
  ticked. A path to the tracker is read only from the owner's page, and a preview applies once. The routes that
  change something are the owner's (an outside client or the agent gets 403 and uses the tools), and a write
  that lands over someone else's is applied again to theirs rather than lost.

- **Registry (`modules/registry`, in Desk): a read-only browser for the Registry.** Kinds with record counts, the
  review queue and the diagnostics; the records of a kind, filtered by lifecycle and owner or searched
  (registry_record_search); a record's fields (the Cite structured view, with its JSON), status and owner, relations
  both ways grouped by type as Cite chips, revisions with a field-by-field diff between two, its review, and the raw
  record; a kind's schema with its fields and allowed relations. The working copy (drafts) by default, Published a
  toggle away. Refreshes on its button and every 30 s while in front. Every call is one of the Registry's read tools
  through the gateway (`registry.tether_command`); changes and review decisions are the agent's, with the Tether
  module's registry_* tools, on the owner's word: the `registry` slot puts them top of mind and tells the agent the
  record in front with its version token and definition hash. Registry records are a Cite kind,
  `registry.record`: `registry:<id>` (`registry:project:surface`) in chat, notes or the terminal is a chip that opens
  the record. The page's sdk exports `RecordBody` (the Cite record view's body) for a module to reuse.

- **Agent Workbench (`modules/workbench`, in Studio): make, edit, evaluate and improve Nanite agents.** An agent is
  an agent directory (libs agent/agentdir) in the Workbench's library, created from a template, duplicated, deleted to
  a trash, imported (a `.tar.gz` or `.zip` archive checked for unsafe paths, links and size, or a directory copied in
  read-only) and exported (the directory, a `workbench.json` manifest and the Workbench's sidecar; never `.nanite/`).
  Tabs for the prompt (agent.md, with Nanite's base prompt shown read-only), skills, tools (.mcp.json,
  permissions.yaml), subtask variants, providers.yaml, reflexes and triggers (libs agent/steer v0.1.0 config in the
  sidecar; Nanite applies it from its next release), context (host.yaml runtime knobs, `compact_at` as a runtime option, context files), history
  (every save a version with a digest and a note; diff and rollback), evals and the assembled prompt. Every save is
  validated as Nanite reads the files, literal credentials refused. Eval suites run through Nanite's eval harness:
  offline by default (each case's script stands in for the model), live only on the owner's confirmation, through the
  app's gateway within a dollar cap and token budgets; graders for text, regex, the ANSWER line, JSON paths, tool
  calls with arguments, steps, tokens, workspace files and a model-graded rubric; runs kept by digest and compared.
  From a run's failures a model proposes edits (file, diff, rationale) that the owner accepts or rejects one by one;
  accepting saves a version. Saves change only authored files, in place (Nanite's `.nanite/` state is never
  touched); eval runs happen in a child process so the server never changes directory; spending, accepting,
  rollback, delete and directory import are the owner's at the page only. `workbench_*` agent tools; none accepts a
  proposal, and the configuration files go through a confirm-level tool. See modules/workbench/README.md.
- **`Host.Agent().Gateway`** gives a module the model gateway the app's agent config names (model, URL, the key
  file's path, never the key and never marshaled), read at the moment of use, for a module that calls a model on the
  owner's action. Only a module whose manifest sets `Gateway: true` gets it.
- **Nanite v0.6.0; Substrate's BOM 768e5f7; libs agent/steer v0.1.0.**

- **(Interim, removed in this release) the agent could run on libs agent/host on the conversation wire** while
  Nanite caught up; superseded by the Nanite runner above.
- **Fixed: an answer to the agent's question is no longer lost when the run that asked has ended.** A `card_ask`
  whose run ends while the card is up (stopped, the app shutting down or restarting) now ends the card
  `abandoned`, not `canceled`, which stays the owner declining; a question left open by a killed app is abandoned at
  the next start. An agent's question that is `abandoned`, or `expired` because `card_ask` stopped waiting, takes one
  late answer (`late: true` on the card); a submitted one is sent to the agent as a turn (errand `late-answer`, out
  of the context trace), queued in the database while the agent is busy and delivered once. The page keeps such a
  card answerable with a note, and keeps what the owner types into an open card as a draft in the browser across a
  reload. See docs/agent.md.
- **Work: Planner, Content and Writer windows.** The Work module's views, ported from Basalisk: a workspace's
  board, outline, calendar, canvas and flow, and an item's detail with its review, sign-off, Torque link and
  revisions. Three windows on one component, one for each preset, with commands to open each on a workspace.
  See modules/work/README.md.
- **Files reaches folders on other hosts over ssh.** The live setting `files.remotes` is a JSON list of
  `{id, label, host, path}`. The host is an ssh destination from the owner's ssh config. Each remote is a place with
  the id `remote:<id>`: it is listed by `files_places`, shown in the Files window's place picker, and taken by
  every files tool's `place` argument. Tool names and schemas are unchanged. The host runs one fixed POSIX script
  per operation over `ssh -o BatchMode=yes -o ConnectTimeout=8`, and every argument is quoted. The denylist is checked
  both on the path given and on the real path the host resolves it to. Reads, listings, downloads (16 MB), searches
  and writes are bounded. The host needs GNU find and coreutils, as any Linux host has. In a remote place a search
  runs the host's grep, so a regular expression there is POSIX extended.
- **The classifier can mint its gateway tokens from Warden** (`classifier.warden` in the agent config, instead of
  `key_file`). Parent credentials are rotate-on-use. Mints hold a lock on the credential file, so apps can share
  one, and save the next parent before the token is used. A mint whose outcome is lost is never replayed: an
  `.inflight` marker stops minting until an operator re-enrolls. Tokens are renewed at two thirds of their life.
  See docs/agent.md.
- **Fixed: message texts are scrubbed before they go to the embedding gateway** (libs `core/util` v0.11.1). The JEV
  path already scrubbed them; the embeddings path (the slot centroid and the emerging report) did not.
- **The centroid judge is on the slot facet.**
  - It is fitted on each slot's description and the newest texts the owner's turns landed in or were moved to,
    and refitted every 25 learned turns.
  - It used to be on `act` and `affect`. A sentence-embedding model groups texts by topic, not by what they ask
    for ("how come the tests broke?" sits nearer "fix the failing test" than any question), so it can tell slots
    and not speech acts.
## [0.3.0] - 2026-11-19

- **The classifier's async tier speaks an LLM gateway.** The `classifier` agent config is now `gateway_url`,
  `dialect`, `key_file`, `decide_model`, `embed_model` and `purpose`. The default dialect, `llm-gateway`, uses JEV's
  System-1 API (`/v1/systemone`) and OpenAI-compatible `/v1/embeddings` with the gateway's model aliases. `tether`
  keeps `/ai/decide` and `/ai/embeddings`. The JEV judge is on only when `decide_model` is set. Changed:
  `decide_url` and `model` (v0.2.0) are now `gateway_url` and `decide_model`. Nothing had configured them yet.
- Docs: the `theme` package is named, and the release workflow's list must have it (#48).

## [0.2.0] - 2026-11-19

- **Modules ported from Basalisk**, in Desk and Studio:
  - **Terminal**: local login shells in PTYs that outlive their windows. Studio also gains Files. (#26)
  - **Viewer**: look at a picture, a video, a recording, a PDF or an HTML mock, and mark what you mean on it.
    (#28)
  - **Diagram**: drawings kept as revisions, with agent tools. (#29)
  - **Inbox**: the owner's Tether mail, read without consuming it, with `module/tetherlink`. (#30)
  - **Reader**: RSS and Atom feeds. (#31)
- **The page side of the desk rules**:
  - the grabbed window's id on a drag, Keep, the attention badge and jump key (#35);
  - the Context window, an inspector on the context trace (#37);
  - unsent input reported, held changes with Apply and Drop, the agent's answer marked seen, and the demo's ghost
    cursor (#40).
- **The chat package binds to the conversation wire**, and the panel follows. The agent is served on the wire with
  the scripted runner.
- **Theme and chrome**:
  - palettes, with every token derived from them and Blade Runner as the default (#23);
  - window borders that do not move on focus, a status bar and a theme picker (#24);
  - no scrollbars drawn in any Surface app (#21).
- **The Design module**:
  - live design review: the gallery on its own page (#9);
  - follow a job from the Designer's replies and its Torque task (#10);
  - approvals bound to the reviewed commit;
  - a draft-only review window and a details dialog (#20);
  - close a job from the window (#22);
  - Approve stays in reach in a narrow window (#25).
- Fixed: closing Attend while events arrive no longer sends on a closed channel (#41). Docs: the ADE framework
  feature list and the ADE audit synthesis (#42).

- **The classifier can pick the slot.** The live setting `surface.agent_selector`: `focus` (the default) or
  `classifier`. With `classifier` set, a sure answer (p ≥ 0.7) for another slot overrules the window in front; a pin
  still wins, and the trace says `classified`.
- **The classifier's centroid judges and emerging labels.**
  - With `classifier.embed_model` set, centroid judges on `act` and `affect` vote at the async tier, through the
    gateway's embeddings.
  - `GET /api/agent/classify/emerging` clusters the turns a facet abstained on, after collapsing near-copies: what
    the owner keeps asking that has no label yet.
- **The classifier's async tier, tone, and hint feedback.**
  - A decision gateway (JEV) named in the agent config file (`classifier.decide_url`) is asked about every
    facet after the turn, off its path. Its result is kept beside the turn (`classified_async`, with the
    `agent.classified` event). With no gateway named it is off.
  - A third facet, `affect`, labels tone (neutral, frustrated, urgent, positive).
  - `POST /api/agent/classify/feedback` keeps and learns the owner's answer to a composer hint. An accepted slot
    hint pins that slot.
  - Start-up training learns only what was kept before start.
- **A classifier labels every message in shadow**: what it asks for (`act`) and which slot it belongs to (`slot`).
  It is built on libs `core/util/classify`, and its result is kept beside the turn in the context trace
  (`classified`). Its slot model learns from the trace, and an owner's re-pin counts as a correction.
  `POST /api/agent/classify` classifies a draft. `GET /api/agent/classify/replay` scores a fresh classifier against
  the focus selector on the trace (`docs/agent.md`). The selector is unchanged.
- **The agent's runs announce themselves**, whichever engine runs them: `agent.run.started` and `agent.run.ended`
  (`finished`, `canceled` or `failed`, with a reason). Attention follows them. The subject `agent` is `working` while
  the agent runs, then `unseen` until the owner has read the answer, or `failed`. The context trace keeps each end
  as a `run_end` signal (`docs/attention.md`).
- **Draft-aware delivery** (desk rule 7). The page reports unsent input with the `composing` action, for a window or
  for the agent panel. A delegate's change to what a window shows, while the owner is composing or has unsaved work
  there, is **held** on the window. It applies when they are done, and the owner can apply or drop it at once (the
  `held` action, the `desk.held` event, an attention item). Unsent input in the panel keeps the focus where it is.
  Drafts and Notes refuse a delegate's edit to a document the owner is working in. `module.Window` gains `Dirty`,
  `Composing` and `Held`, and `moduletest` gains `ToolAs` and `DeskState.SetWorking`.
- **Scripts: one walk-through that runs as an onboarding guide, a recorded demo, or a test** (`docs/scripts.md`).
  Each step is a guide step plus `do` (look-only tool calls that drive the desk, run as the agent) and `expect`
  (checks on the desk). It runs in three modes:
  - `guide`: on the owner's desk, moved on by them;
  - `demo`: on its own, with `script.step` events;
  - `test`: headless, a pass/fail report, the desk put back after.

  There are tools (`script_*`), HTTP routes (`/api/scripts`) and `scripts/record-demo.mjs`, which records a demo
  with headless Chrome's screencast (and ffmpeg, when present).

- **Attention: one list of what waits for the owner** (`docs/attention.md`). There are three states: `needs_you`
  (an open card that asks something), `failed` (an error card) and `unseen` (a window a delegate opened while the
  owner was elsewhere, or a question that expired unanswered). Items are derived from the bus, and only the
  owner's own move marks something seen. `GET /api/attend`, `POST /api/attend/seen`, the `attend.changed` event
  and the agent's `attend_list` tool serve it.

- **The context trace.** Every message records what it put in front of the agent and why: the window in front,
  the slots and why they were chosen, the routed rule, the fired reflexes, and what the budget cut. Beside it,
  the trace keeps what followed: a re-pin, an unpin, the owner moving to another window. This is the training
  set for a classifier that picks slots. `GET /api/agent/trace` and `/trace/export` (JSON lines) serve it, and
  the setting `surface.agent_trace` turns it off (`docs/agent.md`). `slots.Assembly.Trimmed` names the cuts.
  `desk.focus` now says who moved the focus (`by`) and to which view.

- **The desk knows who opened each window, and gives the focus back to the owner** (`docs/desk-rules.md`).
  Each window records `opened_by`, `opener`, `reason`, `retention` and `kept`. When the window in front
  closes, the focus returns to the newest window the owner had there, not to wherever the agent last
  looked. The agent, reflexes and outside clients may not take the focus from unsaved work or close the
  owner's windows. `desk_open` takes `reason` and `retention`. `module.Actor` names who is acting.
  A request without an `Origin` (MCP, the CLI) acts as `outside`.

- **The agent can run as a Nanite agent on the conversation wire** (`SURFACE_AGENT_RUNNER=nanite`): the
  app's tools with their levels, ask-first routing rules, standing approvals that hold across restarts,
  and an agent directory beside the agent config (`docs/agent.md`). Off by default.

Found by the first outside user of the tool (the Folio presets).

- **`surface-ui add` names exact versions.** Every package a registry item imports is recorded at the
  version this repository has installed, and `add` prints one `npm install --save-exact` line with them.
- **`surface-ui add --all`** installs every item the registry has at the lock's ref.
- **`verify` suggests the command that exists where it runs:** `npx surface-ui sync` in an app,
  `node scripts/ui.mjs sync` in this repository.
- Biome's `"recommended": true` (deprecated) is now `"preset": "recommended"`.

## [0.1.0] - 2026-11-18

The first release, and the first an app outside this repository can build on.

- **npm packages.** `@hollis-labs/surface-chat`, `@hollis-labs/surface-cards` and `@hollis-labs/surface-genui`
  (behaviour, no styling) build to JavaScript with types. `@hollis-labs/surface-page` is the page core
  (desktop, agent panel, cards, generated surfaces, ADE overlays) with `/sdk` for a module's views, `/gallery`
  and a Vite plugin (`/vite`); it draws with the app's installed registry components. `@hollis-labs/surface-ui`
  is the `ui` tool (bin `surface-ui`), now with `init` and `add --for <package>`.
- **Import names are the published names** inside Surface too: a module's views import
  `@hollis-labs/surface-page/sdk` (was `@surface/sdk`).
- **The theme is a registry item** (`theme`), installed at the same ref as the components.
- **The Components window is opt-in** for an app (`@hollis-labs/surface-page/gallery`); Surface's own apps
  keep it.
- **Checks.** `make pack-check` (in CI) packs every package, installs the tarballs in an empty directory and
  imports or bundles them there; `scripts/version.mjs` keeps every package on one version.
- The registry: 56 components and the theme. The Go module: `module`, `core`, `app`.
