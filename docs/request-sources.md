# Requests contributions

A module can contribute requests through `ModuleWeb.requestSources`. The page installs only
sources whose module is both compiled into the page and selected in the server manifest. Without
contributions, Requests loads core cards only. There is no fallback that probes optional endpoints
before the manifest is known, and no process-global source registration to leak across page mounts.

A `RequestSourceDefinition` declares its local `id`, error-display `name`, supported `categories`,
`changeTopics`, and a `create(context)` factory. The public types are exported from
`@hollis-labs/surface-page/sdk`. The host qualifies source identity as `<module>:<source>` and binds
`context.api` to that module, irrespective of the window hosting Requests. `ModuleAPI.get` accepts
an optional `{ signal }`; sources must forward the load signal and reject aborted loads.

Each Requests window creates its own session. A session returns normalized `RequestItem`s from
`load(signal)` and supplies a `Renderer`, optional `Controls`, and optional `Expanded` component.
Items have stable source-qualified IDs, attribution (`agent`), category, risk, original domain
`status`, queue interpretation (`done`, `held`), optional reference metadata, and actions. Keep
original domain data in `data` for the module renderer. `status` must not be collapsed into `done`:
for example, Align preserves approved, changes_requested, and parked as distinct outcomes.
Use an unambiguous source prefix for item IDs. The existing `proposal:<id>`,
`seat:<conversation>:<approval>`, and `card:<id>` IDs remain unchanged for links and held state.

Action promises reject on failure. Core owns pending state, failure feedback, and refresh after
success. Renderer-specific controls use `props.run(action)` and clear drafts only when it resolves
true. A source opts into confirmed bulk approval by naming `bulkAction`; core still excludes held,
high/critical-risk, dangerous, and protected card requests. Cards continue to use `CardView`, which
owns their validation, answers, and risk confirmation. This seam does not authorize or relax any
server-side approval policy.

`expanded` metadata names the title, icon, and optional pop-out target. Core draws Back/Close and
pop-out navigation, then passes the owning API, desk, window, and item to `Expanded`. A source's
optional `select(args)` handles legacy incoming window arguments. `agentTarget` supplies grouped
agent navigation only while its source is installed.

Successful loads are rendered independently. A failed source keeps its last successful snapshot;
other sources remain usable, and Retry refreshes the batch. Events arriving during a load schedule
a subsequent snapshot, so an answer cannot be hidden by an older in-flight response. Loading has
an eight-second cancellation deadline. Unmount aborts transport, unsubscribes event/connection
listeners, calls subscription cleanup, and disposes session-local state. A module must also avoid
publishing stale asynchronous results after disposal.

Use Surface change topics for refresh. The optional `subscribe(refresh)` hook exists for a source
whose upstream transport supplies another subscription. Chat's existing host approvals adapter
retains its visible-page 3.5-second refresh cadence there: that upstream pending endpoint currently
has no aggregate Surface approval event. The timer is module-owned and disposed with the queue;
core no longer polls all sources. Replacing that existing upstream polling with a host event is a
separate transport change, not a reason to make chat a shell prerequisite.

The concrete implementations are:

- `modules/align/web/request-model.ts`: proposal loading, status mapping, decisions and notes.
- `modules/align/web/requests.tsx`: proposal preview and note controls.
- `modules/chat/web/request-model.ts`: seat approvals, live seat-name settings, standing scope,
  and window-local answer retention. A successful answer remains done even while the upstream
  pending list drains. Per-item answer errors remain failures and can be retried.
- `modules/chat/web/requests.tsx`: seat approval rendering and the existing upstream refresh adapter.

The full board has one explicit temporary adapter, `modules/align/web/request-board.tsx`. It imports
`AlignWorkbench` and its exported `fromServerProposal` normalizer from
`web/src/desk/AlignWorkbench.tsx`. The board extraction lane must move that implementation to
`modules/align/web/AlignWorkbench.tsx` and its underlying `web/src/desk/align-contract.ts` to
`modules/align/web/align-contract.ts`, then change the adapter to import `./AlignWorkbench`
(and update the existing Align view entry). The board currently includes Drop Pad and its own absolute Align calls; this
packet does not relocate or change that host/workbench ownership. The preview's normalization
comes through the same adapter until that contract moves. No request-specific preview or decision
logic remains in core. This is a Requests boundary preparation, not completion of the whole page
or module extraction. The module files can subsequently move to `hollis-labs/manifold-modules`
with their history once the board dependency is resolved.

Run `node --test web/src/desk/request-*.test.ts` for source and loader behavior, `npm test` for the
page suite, and `node scripts/requests-boundary.mjs` for isolated browser checks at 1280 and 390
pixels. The browser fixture serves synthetic HTTP responses and uses a disposable browser profile
under ignored `data/`; it does not start or modify a live app. Pass `--out <directory>` to retain
screenshots. The module Go tests remain under `modules/align` and `modules/chat`.
